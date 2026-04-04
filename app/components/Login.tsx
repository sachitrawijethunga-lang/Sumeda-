
import React, { useState } from 'react';
import { Role } from '../types';
import { ShieldCheck, Stethoscope, Mail } from 'lucide-react';
import { StaffRegistration } from './StaffRegistration';
import { PatientAccountRegistration } from './PatientAccountRegistration';
import { PasswordInput } from './PasswordInput';
import { validatePasswordComplexity } from '../shared/passwordPolicy';

interface LoginProps {
    onLogin: (role: Role, patientId?: string, user?: any) => void;
}

export const Login: React.FC<LoginProps> = ({ onLogin }) => {
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [loginMode, setLoginMode] = useState<'PATIENT' | 'STAFF'>('PATIENT');
    const [authView, setAuthView] = useState<'SIGN_IN' | 'STAFF_REGISTER' | 'PATIENT_REGISTER'>('SIGN_IN');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');

    const handleEmailLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        const normalizedEmail = email.trim().toLowerCase();
        const normalizedPassword = password;

        if (!normalizedEmail || !normalizedPassword) {
            setError('Email and password are required.');
            return;
        }

        const passwordValidationError = validatePasswordComplexity(normalizedPassword);
        if (passwordValidationError) {
            setError(passwordValidationError);
            return;
        }

        setIsLoading(true);
        setError(null);
        try {
            const payload = {
                email: normalizedEmail,
                password: normalizedPassword
            };
            const response = await fetch('/api/auth/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                credentials: 'include',
                body: JSON.stringify(payload)
            });

            if (!response.ok) {
                let message = `Login failed (${response.status}).`;
                try {
                    const payload = await response.json();
                    if (payload?.error) {
                        message = payload.error;
                    }
                } catch {
                    // Ignore JSON parse failures for non-JSON responses.
                }
                throw new Error(message);
            }

            const payload_resp = await response.json();
            const user = payload_resp?.user;

            if (!user) {
                throw new Error('Invalid login response from server.');
            }

            // Token is now stored in HTTP-only cookie by the server
            // No need to manually store it in localStorage

            const role = user.role as Role;
            const patientId = user.patientId as string | undefined;
            onLogin(role, patientId, user);
        } catch (err: any) {
            console.error("Login failed", err);
            setError(err.message || "Failed to sign in. Please try again.");
        } finally {
            setIsLoading(false);
        }
    };

    if (authView === 'STAFF_REGISTER') {
        return (
            <div className="min-h-screen flex items-center justify-center p-8 bg-slate-50">
                <StaffRegistration
                    onBack={() => {
                        setAuthView('SIGN_IN');
                        setError(null);
                    }}
                    onRegisterSuccess={() => {
                        setAuthView('SIGN_IN');
                        setError('Registration completed. Await admin approval before signing in.');
                    }}
                />
            </div>
        );
    }

    if (authView === 'PATIENT_REGISTER') {
        return (
            <div className="min-h-screen flex items-center justify-center p-8 bg-slate-50">
                <PatientAccountRegistration
                    onBack={() => {
                        setAuthView('SIGN_IN');
                        setError(null);
                    }}
                    onRegisterSuccess={async (registeredEmail, registeredPassword) => {
                        setEmail(registeredEmail);
                        setPassword(registeredPassword);
                        setAuthView('SIGN_IN');
                        setError(null);

                        try {
                            const response = await fetch('/api/auth/login', {
                                method: 'POST',
                                headers: {
                                    'Content-Type': 'application/json'
                                },
                                credentials: 'include',
                                body: JSON.stringify({
                                    email: registeredEmail,
                                    password: registeredPassword
                                })
                            });

                            if (!response.ok) {
                                throw new Error('Registration succeeded. Please sign in manually.');
                            }

                            const payload = await response.json();
                            const user = payload?.user;
                            if (!user) {
                                throw new Error('Registration succeeded. Please sign in manually.');
                            }

                            onLogin(user.role as Role, user.patientId as string | undefined, user);
                        } catch (err: any) {
                            setError(err?.message || 'Registration succeeded. Please sign in manually.');
                        }
                    }}
                />
            </div>
        );
    }

    return (
        <div className="min-h-screen flex font-sans bg-white">
            {/* Left Pane - Branding (Hidden on mobile) */}
            <div className="hidden lg:flex lg:w-1/2 relative bg-slate-900 text-white p-12 flex-col justify-between overflow-hidden">
                <div className="absolute inset-0 opacity-20 bg-[radial-gradient(circle_at_20%_20%,#14b8a6_0%,transparent_35%),radial-gradient(circle_at_80%_30%,#334155_0%,transparent_35%),radial-gradient(circle_at_50%_80%,#0f766e_0%,transparent_45%)]"></div>
                <div className="absolute inset-0 bg-gradient-to-t from-slate-900/90 via-slate-900/50 to-transparent"></div>
                
                <div className="relative z-10 flex items-center gap-3">
                    <div className="w-12 h-12 bg-teal-500 rounded-xl flex items-center justify-center text-white shadow-lg">
                        <Stethoscope size={24} />
                    </div>
                    <span className="text-2xl font-black tracking-tight">Deep Diagnostics</span>
                </div>

                <div className="relative z-10 max-w-lg">
                    <h2 className="text-4xl font-medium leading-tight mb-6">
                        "The new standard in electronic medical records. Seamless, secure, and built for modern healthcare."
                    </h2>
                    <div className="flex items-center gap-4">
                        <div className="w-12 h-12 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center">
                            <ShieldCheck className="text-teal-400" size={20} />
                        </div>
                        <div>
                            <p className="font-bold">Enterprise Grade Security</p>
                            <p className="text-slate-400 text-sm">HIPAA compliant infrastructure</p>
                        </div>
                    </div>
                </div>
            </div>

            {/* Right Pane - Login Form */}
            <div className="w-full lg:w-1/2 flex items-center justify-center p-8 sm:p-12">
                <div className="max-w-md w-full animate-in fade-in slide-in-from-bottom-4 duration-700">
                    <div className="lg:hidden flex items-center gap-3 mb-10">
                        <div className="w-10 h-10 bg-teal-600 rounded-xl flex items-center justify-center text-white shadow-lg">
                            <Stethoscope size={20} />
                        </div>
                        <span className="text-xl font-black tracking-tight text-slate-800">Deep Diagnostics</span>
                    </div>

                    <h1 className="text-3xl font-black text-slate-900 tracking-tight mb-2">Welcome back</h1>
                    <p className="text-slate-500 mb-8">Please enter your details to sign in to your account.</p>
                    
                    <div className="flex p-1 mb-8 bg-slate-100/80 rounded-2xl backdrop-blur-sm border border-slate-200/50">
                        <button 
                            type="button"
                            onClick={() => { setLoginMode('PATIENT'); setError(null); }}
                            className={`flex-1 py-2.5 text-sm font-bold rounded-xl transition-all duration-200 ${loginMode === 'PATIENT' ? 'bg-white text-teal-700 shadow-sm border border-slate-200/50' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                            Patient Portal
                        </button>
                        <button 
                            type="button"
                            onClick={() => { setLoginMode('STAFF'); setError(null); }}
                            className={`flex-1 py-2.5 text-sm font-bold rounded-xl transition-all duration-200 ${loginMode === 'STAFF' ? 'bg-white text-teal-700 shadow-sm border border-slate-200/50' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                            Staff Access
                        </button>
                    </div>

                    <div className="space-y-5">
                        {error && (
                            <div role="alert" className="p-4 bg-red-50/80 border border-red-100 text-red-600 rounded-2xl text-sm font-medium flex items-start gap-3">
                                <div className="mt-0.5"><ShieldCheck size={16} /></div>
                                <div>{error}</div>
                            </div>
                        )}

                        <form onSubmit={(e) => { e.preventDefault(); handleEmailLogin(e); }} className="space-y-4">
                            <div>
                                <label htmlFor="login-email" className="text-xs font-bold text-slate-700 uppercase tracking-wider ml-1">Email Address</label>
                                <div className="relative group mt-1">
                                    <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-teal-500 transition-colors" size={18} />
                                    <input 
                                        id="login-email"
                                        type="email" 
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        className="w-full pl-11 pr-4 py-3.5 bg-white border border-slate-200 rounded-2xl outline-none focus:ring-4 focus:ring-teal-50 focus:border-teal-400 transition-all text-slate-800 placeholder:text-slate-400 shadow-sm"
                                        placeholder="Enter your email"
                                        required
                                    />
                                </div>
                            </div>
                            <div>
                                <PasswordInput
                                    id="login-password"
                                    label="Password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    required
                                    minLength={8}
                                    placeholder="••••••••"
                                    autoComplete="current-password"
                                    inputClassName="w-full px-4 py-3.5 bg-white border border-slate-200 rounded-2xl outline-none focus:ring-4 focus:ring-teal-50 focus:border-teal-400 transition-all text-slate-800 placeholder:text-slate-400 shadow-sm"
                                />
                            </div>
                            <button 
                                type="submit" 
                                disabled={isLoading}
                                className="w-full py-3.5 bg-teal-600 hover:bg-teal-700 text-white rounded-2xl font-bold transition-all shadow-lg shadow-teal-600/20 disabled:opacity-70"
                            >
                                {isLoading ? 'Signing in...' : 'Sign In'}
                            </button>
                        </form>

                        <div className="grid grid-cols-1 gap-2 mt-4">
                            <button
                                type="button"
                                onClick={() => setAuthView(loginMode === 'STAFF' ? 'STAFF_REGISTER' : 'PATIENT_REGISTER')}
                                className="w-full py-2.5 border border-slate-200 rounded-xl text-slate-700 hover:bg-slate-50 transition-all text-sm font-semibold"
                            >
                                {loginMode === 'STAFF' ? 'Register Staff Account' : 'Create Patient Portal Account'}
                            </button>
                        </div>
                        
                        <p className="text-center text-xs text-slate-500 font-medium mt-6">
                            {loginMode === 'PATIENT' 
                                ? "Secure access to your medical records, prescriptions, and appointments." 
                                : "Authorized personnel only. All access is logged and monitored."}
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
};
