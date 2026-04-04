import React, { useState } from 'react';
import { Patient, AdminConfig, Role } from '../types';
import { PatientRegistration } from './PatientRegistration';
import { Search, UserPlus, ArrowRight } from 'lucide-react';
import { isValidSriLankanNicOrPassport } from '../shared/patientIdentity';

interface PatientLinkOrRegisterProps {
    onRegister: (patient: Partial<Patient> & { fullName: string; dob: string; sex: 'Male' | 'Female'; contactNumber: string }) => void;
    onLinkSuccess: (patientId: string) => void;
    onCancel: () => void;
    config: AdminConfig;
}

export const PatientLinkOrRegister: React.FC<PatientLinkOrRegisterProps> = ({ onRegister, onLinkSuccess, onCancel, config }) => {
    const [mode, setMode] = useState<'CHOICE' | 'LINK' | 'REGISTER'>('CHOICE');
    const [nic, setNic] = useState('');
    const [email, setEmail] = useState('');
    const [fullName, setFullName] = useState('');
    const [dob, setDob] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [fieldErrors, setFieldErrors] = useState<{
        nic?: string;
        email?: string;
        fullName?: string;
        dob?: string;
    }>({});

    const validateNic = (value: string): string | undefined => {
        const normalized = value.trim().toUpperCase();
        if (!normalized) return 'NIC is required.';
        if (!isValidSriLankanNicOrPassport(normalized)) return 'Invalid NIC format.';
        return undefined;
    };

    const validateEmail = (value: string): string | undefined => {
        const normalized = value.trim().toLowerCase();
        if (!normalized) return 'Email is required.';
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return 'Invalid email address.';
        return undefined;
    };

    const validateFullName = (value: string): string | undefined => {
        const normalized = value.trim().replace(/\s+/g, ' ');
        if (!normalized) return 'Full name is required.';
        if (normalized.length < 3 || !/^[A-Za-z][A-Za-z\s.'-]{1,99}$/.test(normalized)) return 'Invalid full name format.';
        return undefined;
    };

    const validateDob = (value: string): string | undefined => {
        const normalized = value.trim();
        if (!normalized) return 'Date of birth is required.';
        const parsed = new Date(normalized);
        if (Number.isNaN(parsed.getTime()) || parsed > new Date()) return 'Invalid date of birth.';
        return undefined;
    };

    const updateFieldError = (field: 'nic' | 'email' | 'fullName' | 'dob', message?: string) => {
        setFieldErrors(prev => ({ ...prev, [field]: message }));
    };

    const validateAll = (): boolean => {
        const nicError = validateNic(nic);
        const emailError = validateEmail(email);
        const fullNameError = validateFullName(fullName);
        const dobError = validateDob(dob);

        setFieldErrors({
            nic: nicError,
            email: emailError,
            fullName: fullNameError,
            dob: dobError,
        });

        return !nicError && !emailError && !fullNameError && !dobError;
    };

    const handleLink = async () => {
        const normalizedNic = nic.trim().toUpperCase();
        const normalizedEmail = email.trim().toLowerCase();
        const normalizedFullName = fullName.trim().replace(/\s+/g, ' ');
        const normalizedDob = dob.trim();

        if (!validateAll()) {
            return;
        }

        setIsLoading(true);
        setError(null);
        setSuccessMessage(null);

        try {
            const linkResponse = await fetch('/api/auth/link-patient', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                credentials: 'include',
                body: JSON.stringify({
                    nic: normalizedNic,
                    email: normalizedEmail,
                    fullName: normalizedFullName,
                    dob: normalizedDob,
                })
            });

            if (!linkResponse.ok) {
                let serverError = `Failed to link patient record (${linkResponse.status})`;
                try {
                    const payload = await linkResponse.json();
                    if (payload?.error) {
                        serverError = payload.error;
                    }
                    if (payload?.requiresAdminReview) {
                        setError('Your details do not match. Please contact admin for review.');
                        return;
                    }
                } catch {
                    // Ignore JSON parsing failures for non-JSON responses.
                }
                throw new Error(serverError);
            }

            const payload = await linkResponse.json();
            const patientId = payload?.patientId as string | undefined;
            if (!patientId) {
                throw new Error('Linked successfully but no patientId was returned.');
            }

            setSuccessMessage('Your clinic record has been synced.');
            setTimeout(() => onLinkSuccess(patientId), 900);
        } catch (err) {
            console.error("Error linking account:", err);
            setError((err as Error)?.message || "An error occurred while linking your account. Please try again.");
        } finally {
            setIsLoading(false);
        }
    };

    if (mode === 'REGISTER') {
        return (
            <div className="bg-white p-8 rounded-[40px] shadow-sm border border-slate-100 mb-8">
                <button onClick={() => setMode('CHOICE')} className="text-teal-600 font-bold text-sm mb-6 hover:underline">
                    &larr; Back
                </button>
                <PatientRegistration 
                    onSave={onRegister} 
                    onCancel={onCancel} 
                    config={config} 
                    role={Role.PATIENT} 
                />
            </div>
        );
    }

    if (mode === 'LINK') {
        return (
            <div className="bg-white p-8 rounded-[40px] shadow-sm border border-slate-100 mb-8 max-w-md mx-auto">
                <button onClick={() => setMode('CHOICE')} className="text-teal-600 font-bold text-sm mb-6 hover:underline">
                    &larr; Back
                </button>
                <h2 className="text-2xl font-black text-slate-800 mb-2">Link Existing Record</h2>
                <p className="text-slate-500 mb-2 text-sm">Enter NIC, email, full name, and date of birth exactly as your clinic record.</p>
                <p className="text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-6 text-xs font-semibold">
                    Note: first create a portal account, then your clinic record sync is verified automatically. If NIC, email, name, and DOB all match, sync succeeds; otherwise your account is held for admin review.
                </p>
                
                {error && (
                    <div className="p-4 bg-red-50 text-red-600 rounded-2xl text-sm font-medium mb-6">
                        {error}
                    </div>
                )}

                {successMessage && (
                    <div className="p-4 bg-emerald-50 text-emerald-700 rounded-2xl text-sm font-medium mb-6">
                        {successMessage}
                    </div>
                )}

                <div className="space-y-4">
                    <div>
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider ml-1">NIC / Passport Number *</label>
                        <input 
                            type="text" 
                            value={nic}
                            onChange={(e) => {
                                setNic(e.target.value);
                                updateFieldError('nic', validateNic(e.target.value));
                            }}
                            className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:ring-4 focus:ring-teal-50 focus:border-teal-400 transition-all mt-1"
                            placeholder="e.g., 851234567V"
                        />
                        {fieldErrors.nic ? <p className="text-xs text-red-600 mt-1">{fieldErrors.nic}</p> : null}
                    </div>

                    <div>
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider ml-1">Email *</label>
                        <input 
                            type="email" 
                            value={email}
                            onChange={(e) => {
                                setEmail(e.target.value);
                                updateFieldError('email', validateEmail(e.target.value));
                            }}
                            className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:ring-4 focus:ring-teal-50 focus:border-teal-400 transition-all mt-1"
                            placeholder="you@example.com"
                        />
                        {fieldErrors.email ? <p className="text-xs text-red-600 mt-1">{fieldErrors.email}</p> : null}
                    </div>

                    <div>
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider ml-1">Full Name *</label>
                        <input
                            type="text"
                            value={fullName}
                            onChange={(e) => {
                                setFullName(e.target.value);
                                updateFieldError('fullName', validateFullName(e.target.value));
                            }}
                            className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:ring-4 focus:ring-teal-50 focus:border-teal-400 transition-all mt-1"
                            placeholder="Enter your full name"
                        />
                        {fieldErrors.fullName ? <p className="text-xs text-red-600 mt-1">{fieldErrors.fullName}</p> : null}
                    </div>

                    <div>
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider ml-1">Date of Birth *</label>
                        <input
                            type="date"
                            value={dob}
                            onChange={(e) => {
                                setDob(e.target.value);
                                updateFieldError('dob', validateDob(e.target.value));
                            }}
                            max={new Date().toISOString().split('T')[0]}
                            className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:ring-4 focus:ring-teal-50 focus:border-teal-400 transition-all mt-1"
                        />
                        {fieldErrors.dob ? <p className="text-xs text-red-600 mt-1">{fieldErrors.dob}</p> : null}
                    </div>
                    
                    <button 
                        onClick={handleLink}
                        disabled={isLoading}
                        className="w-full flex items-center justify-center gap-2 p-4 bg-teal-600 text-white rounded-2xl hover:bg-teal-700 transition-all font-black shadow-xl shadow-teal-200 disabled:opacity-50"
                    >
                        {isLoading ? 'Linking...' : 'Link Account'}
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="bg-white p-8 md:p-12 rounded-[40px] shadow-sm border border-slate-100 mb-8 max-w-2xl mx-auto text-center">
            <h2 className="text-3xl font-black text-slate-800 mb-4">Welcome to Deep Diagnostics</h2>
            <p className="text-slate-500 mb-10">To access your patient portal, please tell us if you have visited us before.</p>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <button 
                    onClick={() => setMode('LINK')}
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
                    onClick={() => setMode('REGISTER')}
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
            
            <button onClick={onCancel} className="mt-10 text-slate-400 hover:text-slate-600 font-medium text-sm transition-colors">
                Cancel and Sign Out
            </button>
        </div>
    );
};
