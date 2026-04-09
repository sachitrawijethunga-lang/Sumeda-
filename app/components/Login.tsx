import React, { useState } from 'react';
import { Role } from '../types';
import { ShieldCheck, Stethoscope, Mail, Search, UserPlus, ArrowRight } from 'lucide-react';
import { StaffRegistration } from './StaffRegistration';
import { PatientAccountRegistration } from './PatientAccountRegistration';
import { PasswordInput } from './PasswordInput';

interface LoginProps {
    onLogin: (role: Role, patientId?: string, user?: any) => void;
}

export const Login: React.FC<LoginProps> = ({ onLogin }) => {
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [loginMode, setLoginMode] = useState<'PATIENT' | 'STAFF'>('PATIENT');
    const [authView, setAuthView] = useState<'SIGN_IN' | 'STAFF_REGISTER' | 'PATIENT_REGISTER' | 'PATIENT_CHOICE'>('SIGN_IN');
    const [selectedPatientType, setSelectedPatientType] = useState<'EXISTING' | 'NEW' | null>(null);
    const [identifier, setIdentifier] = useState('');
    const [password, setPassword] = useState('');

    const handleEmailLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        const normalizedIdentifier = identifier.trim();
        const normalizedPassword = password;

        if (!normalizedIdentifier || !normalizedPassword) {
            setError('Email/NIC and password are required.');
            return;
        }

        setIsLoading(true);
        setError(null);
        try {
            const response = await fetch('/api/auth/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                credentials: 'include',
                body: JSON.stringify({
                    identifier: normalizedIdentifier,
                    password: normalizedPassword
                })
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

            const payloadResp = await response.json();
            const user = payloadResp?.user;

            if (!user) {
                throw new Error('Invalid login response from server.');
            }

            onLogin(user.role as Role, user.patientId as string | undefined, user);
        } catch (err: any) {
            console.error('Login failed', err);
            setError(err.message || 'Failed to sign in. Please try again.');
        } finally {
            setIsLoading(false);
        }
    };

    if (authView === 'PATIENT_CHOICE') {
        return (
            <div className="min-h-screen flex items-center justify-center p-8 bg-slate-50">
                <div className="w-full max-w-2xl mx-auto bg-white p-8 md:p-12 rounded-[40px] shadow-sm border border-slate-100 text-center">
                    <button
                        type="button"
                        onClick={() => {
                            setAuthView('SIGN_IN');
                            setLoginMode('PATIENT');
                            setError(null);
                        }}
                        className="text-slate-500 hover:text-slate-800 mb-6 transition-colors text-sm font-semibold"
                    >
                        Back to Login
                    </button>

                    <h2 className="text-3xl font-black text-slate-800 mb-4">Welcome to Deep Diagnostics</h2>
                    <p className="text-slate-500 mb-10">To access your patient portal, tell us whether you have visited before.</p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <button
                            type="button"
                            onClick={() => {
                                setSelectedPatientType('EXISTING');
                                setAuthView('PATIENT_REGISTER');
                                setError(null);
                            }}
                            className="flex flex-col items-center p-8 border-2 border-slate-100 rounded-3xl hover:border-teal-500 hover:bg-teal-50 transition-all group"
                        >
                            <div className="w-16 h-16 bg-slate-100 group-hover:bg-teal-100 rounded-full flex items-center justify-center text-slate-400 group-hover:text-teal-600 mb-4 transition-colors">
                                <Search size={32} />
                            </div>
                            <h3 className="text-lg font-black text-slate-800 mb-2">Existing Patient</h3>
                            <p className="text-sm text-slate-500 mb-4">I have visited this clinic before and can verify using NIC/passport or email.</p>
                            <div className="mt-auto flex items-center text-teal-600 font-bold text-sm">
                                Link Account <ArrowRight size={16} className="ml-1" />
                            </div>
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                setSelectedPatientType('NEW');
                                setAuthView('PATIENT_REGISTER');
                                setError(null);
                            }}
                            className="flex flex-col items-center p-8 border-2 border-slate-100 rounded-3xl hover:border-teal-500 hover:bg-teal-50 transition-all group"
                        >
                            <div className="w-16 h-16 bg-slate-100 group-hover:bg-teal-100 rounded-full flex items-center justify-center text-slate-400 group-hover:text-teal-600 mb-4 transition-colors">
                                <UserPlus size={32} />
                            </div>
                            <h3 className="text-lg font-black text-slate-800 mb-2">New Patient</h3>
                            <p className="text-sm text-slate-500 mb-4">This is my first time visiting Deep Diagnostics.</p>
                            <div className="mt-auto flex items-center text-teal-600 font-bold text-sm">
                                Register New Account <ArrowRight size={16} className="ml-1" />
                            </div>
                        </button>
                    </div>
                </div>
            </div>
        );
    }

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
                    initialPatientType={selectedPatientType || undefined}
                    onBack={() => {
                        setAuthView('PATIENT_CHOICE');
                        setSelectedPatientType(null);
                        setError(null);
                    }}
                    onRegisterSuccess={async (registeredIdentifier, registeredPassword) => {
                        setIdentifier(registeredIdentifier);
                        setPassword(registeredPassword);
                        setAuthView('SIGN_IN');
                        setSelectedPatientType(null);
                        setError(null);

                        try {
                            const response = await fetch('/api/auth/me', {
                                credentials: 'include'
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
                        Secure, modern access for patients and staff across appointments, records, and pharmacy workflows.
                    </h2>
                    <div className="flex items-center gap-4">
                        <div className="w-12 h-12 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center">
                            <ShieldCheck className="text-teal-400" size={20} />
                        </div>
                        <div>
                            <p className="font-bold">Protected clinical access</p>
                            <p className="text-slate-400 text-sm">Encrypted sign-in and role-based access controls.</p>
                        </div>
                    </div>
                </div>
            </div>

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

                    <div className="mb-8 flex rounded-2xl border border-slate-200/50 bg-slate-100/80 p-1 backdrop-blur-sm">
                        <button
                            type="button"
                            onClick={() => {
                                setLoginMode('PATIENT');
                                setError(null);
                            }}
                            className={`flex-1 rounded-xl py-2.5 text-sm font-bold transition-all duration-200 ${loginMode === 'PATIENT' ? 'border border-slate-200/50 bg-white text-teal-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                            Patient Portal
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setLoginMode('STAFF');
                                setError(null);
                            }}
                            className={`flex-1 rounded-xl py-2.5 text-sm font-bold transition-all duration-200 ${loginMode === 'STAFF' ? 'border border-slate-200/50 bg-white text-teal-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                            Staff Access
                        </button>
                    </div>

                    <div className="space-y-5">
                        {error && (
                            <div role="alert" className="flex items-start gap-3 rounded-2xl border border-red-100 bg-red-50/80 p-4 text-sm font-medium text-red-700">
                                <div className="mt-0.5"><ShieldCheck size={16} /></div>
                                <div>{error}</div>
                            </div>
                        )}

                        <form onSubmit={handleEmailLogin} className="space-y-4">
                            <div>
                                <label htmlFor="login-identifier" className="field-label ml-1">Email or NIC / Passport</label>
                                <div className="relative group mt-1">
                                    <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-teal-500 transition-colors" size={18} />
                                    <input
                                        id="login-identifier"
                                        type="text"
                                        value={identifier}
                                        onChange={(e) => setIdentifier(e.target.value)}
                                        className="field-input pl-11 pr-4 py-3.5 shadow-sm placeholder:text-slate-400"
                                        placeholder="you@example.com or 851234567V"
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
                                    placeholder="........"
                                    autoComplete="current-password"
                                    inputClassName="field-input px-4 py-3.5 shadow-sm placeholder:text-slate-400"
                                />
                            </div>
                            <button
                                type="submit"
                                disabled={isLoading}
                                className="btn-primary w-full rounded-2xl py-3.5 shadow-lg shadow-teal-600/20"
                            >
                                {isLoading ? 'Signing in...' : 'Sign In'}
                            </button>
                        </form>

                        <div className="grid grid-cols-1 gap-2 mt-4">
                            {loginMode === 'PATIENT' ? (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setAuthView('PATIENT_CHOICE');
                                        setError(null);
                                    }}
                                    className="btn-secondary w-full justify-center"
                                >
                                    Create Patient Portal Account
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => setAuthView('STAFF_REGISTER')}
                                    className="btn-secondary w-full justify-center"
                                >
                                    Register Staff Account
                                </button>
                            )}
                        </div>

                        <p className="text-center text-xs text-slate-500 font-medium mt-6">
                            {loginMode === 'PATIENT'
                                ? 'Secure access to your medical records, prescriptions, and appointments.'
                                : 'Authorized personnel only. All access is logged and monitored.'}
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
};
