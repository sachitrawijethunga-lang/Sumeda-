import React, { useState } from 'react';
import { Role } from '../types';
import { ShieldCheck, UserPlus, ArrowLeft } from 'lucide-react';
import { PasswordInput } from './PasswordInput';
import { PASSWORD_MIN_LENGTH, validatePasswordComplexity } from '../shared/passwordPolicy';

type ExternalUser = {
    displayName?: string | null;
    email?: string | null;
};

interface StaffRegistrationProps {
    onBack: () => void;
    onRegisterSuccess: (role: Role) => void;
    googleUser?: ExternalUser | null;
}

export const StaffRegistration: React.FC<StaffRegistrationProps> = ({ onBack, onRegisterSuccess, googleUser }) => {
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [formData, setFormData] = useState({
        fullName: googleUser?.displayName || '',
        email: googleUser?.email || '',
        password: '',
        confirmPassword: '',
        role: Role.NURSE,
        secretCode: '',
        slmcNumber: '',
        agreedToTerms: false
    });

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value, type } = e.target;
        const checked = type === 'checkbox' ? (e.target as HTMLInputElement).checked : undefined;
        setFormData(prev => ({
            ...prev,
            [name]: type === 'checkbox' ? checked : value
        }));
    };

    const handleRegister = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);

        const normalizedFullName = formData.fullName.trim().replace(/\s+/g, ' ');
        const normalizedEmail = formData.email.trim().toLowerCase();
        const normalizedSecretCode = formData.secretCode.trim();
        const normalizedPassword = formData.password;
        const normalizedConfirmPassword = formData.confirmPassword;
        const normalizedSlmc = formData.slmcNumber.trim();

        if (!normalizedFullName || normalizedFullName.length < 3) {
            setError('Full name must be at least 3 characters.');
            return;
        }

        if (!/^[A-Za-z][A-Za-z\s.'-]{1,99}$/.test(normalizedFullName)) {
            setError('Full name can only contain letters, spaces, apostrophes, periods, and hyphens.');
            return;
        }

        if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
            setError('Please enter a valid email address.');
            return;
        }

        // Validation
        if (!googleUser) {
            if (!normalizedPassword || !normalizedSecretCode) {
                setError("Please fill in all required fields.");
                return;
            }
        } else {
            if (!normalizedSecretCode) {
                setError("Please enter the secret code.");
                return;
            }
        }

        const passwordValidationError = validatePasswordComplexity(normalizedPassword);
        if (passwordValidationError) {
            setError(passwordValidationError);
            return;
        }

        if (normalizedPassword !== normalizedConfirmPassword) {
            setError('Passwords do not match.');
            return;
        }

        if (formData.role === Role.DOCTOR) {
            if (!normalizedSlmc) {
                setError("SLMC Number is required for Doctors.");
                return;
            }
            if (!/^\d{5}$/.test(normalizedSlmc)) {
                setError("SLMC Number must be exactly 5 digits.");
                return;
            }
        }

        if (!formData.agreedToTerms) {
            setError("You must agree to the terms and conditions.");
            return;
        }

        setIsLoading(true);

        try {
            const response = await fetch('/api/auth/register-staff', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    fullName: normalizedFullName,
                    email: normalizedEmail,
                    password: normalizedPassword,
                    confirmPassword: normalizedConfirmPassword,
                    role: formData.role,
                    secretCode: normalizedSecretCode,
                    slmcNumber: formData.role === Role.DOCTOR ? normalizedSlmc : undefined,
                    agreedToTerms: formData.agreedToTerms
                })
            });

            if (!response.ok) {
                let message = `Registration failed (${response.status})`;
                try {
                    const payload = await response.json();
                    if (payload?.error) {
                        message = payload.error;
                    }
                } catch {
                    // Ignore non-JSON responses.
                }
                throw new Error(message);
            }

            onRegisterSuccess(formData.role);
        } catch (err: any) {
            console.error("Registration failed", err);
            if (err.message?.includes('permission-denied') || err.code === 'permission-denied') {
                setError("Invalid secret code for the selected role. Please contact your administrator.");
            } else {
                setError(err.message || "Failed to register. Please try again.");
            }
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="w-full max-w-md mx-auto">
            <button 
                type="button"
                onClick={onBack}
                className="flex items-center text-slate-500 hover:text-slate-800 mb-6 transition-colors"
            >
                <ArrowLeft size={16} className="mr-2" />
                Back to Login
            </button>

            <div className="text-center mb-8">
                <div className="w-16 h-16 bg-teal-100 text-teal-600 rounded-full flex items-center justify-center mx-auto mb-4">
                    <UserPlus size={32} />
                </div>
                <h2 className="text-2xl font-bold text-slate-800">Staff Registration</h2>
                <p className="text-slate-500 mt-2">Join the Deep Diagnostics team</p>
            </div>

            {error && (
                <div className="mb-6 p-4 bg-red-50 text-red-700 rounded-xl flex items-start gap-3 border border-red-100">
                    <ShieldCheck className="shrink-0 mt-0.5" size={18} />
                    <p className="text-sm">{error}</p>
                </div>
            )}

            <form onSubmit={(e) => { e.preventDefault(); handleRegister(e); }} className="space-y-5">
                {!googleUser && (
                    <>
                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1">Full Name *</label>
                            <input 
                                type="text" 
                                name="fullName"
                                value={formData.fullName}
                                onChange={handleChange}
                                className="w-full p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all"
                                placeholder="Dr. Jane Doe"
                                required
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1">Email Address *</label>
                            <input 
                                type="email" 
                                name="email"
                                value={formData.email}
                                onChange={handleChange}
                                className="w-full p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all"
                                placeholder="jane.doe@example.com"
                                required
                            />
                        </div>

                        <PasswordInput
                            name="password"
                            label="Password *"
                            value={formData.password}
                            onChange={handleChange}
                            placeholder="••••••••"
                            required
                            minLength={PASSWORD_MIN_LENGTH}
                            autoComplete="new-password"
                        />

                        <PasswordInput
                            name="confirmPassword"
                            label="Confirm Password *"
                            value={formData.confirmPassword}
                            onChange={handleChange}
                            placeholder="••••••••"
                            required
                            minLength={PASSWORD_MIN_LENGTH}
                            autoComplete="new-password"
                        />
                    </>
                )}

                {googleUser && (
                    <>
                        <PasswordInput
                            name="password"
                            label="Password *"
                            value={formData.password}
                            onChange={handleChange}
                            placeholder="••••••••"
                            required
                            minLength={PASSWORD_MIN_LENGTH}
                            autoComplete="new-password"
                        />

                        <PasswordInput
                            name="confirmPassword"
                            label="Confirm Password *"
                            value={formData.confirmPassword}
                            onChange={handleChange}
                            placeholder="••••••••"
                            required
                            minLength={PASSWORD_MIN_LENGTH}
                            autoComplete="new-password"
                        />
                    </>
                )}

                <div className="grid grid-cols-2 gap-4">
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Role *</label>
                        <select 
                            name="role"
                            value={formData.role}
                            onChange={handleChange}
                            className="w-full p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all"
                        >
                            <option value={Role.DOCTOR}>Doctor</option>
                            <option value={Role.NURSE}>Nurse</option>
                            <option value={Role.ADMIN}>Admin</option>
                        </select>
                    </div>
                    <PasswordInput
                        name="secretCode"
                        label="Secret Code *"
                        value={formData.secretCode}
                        onChange={handleChange}
                        placeholder="Role Code"
                        required
                    />
                </div>

                {formData.role === Role.DOCTOR && (
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">SLMC Number *</label>
                        <input 
                            type="text" 
                            name="slmcNumber"
                            value={formData.slmcNumber}
                            onChange={handleChange}
                            className="w-full p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all"
                            placeholder="e.g. 12345"
                            required={formData.role === Role.DOCTOR}
                            pattern="\d{5}"
                            maxLength={5}
                            title="SLMC Number must be exactly 5 digits"
                        />
                    </div>
                )}

                <div className="mt-6 p-4 bg-slate-50 rounded-xl border border-slate-200">
                    <label className="flex items-start gap-3 cursor-pointer">
                        <input 
                            type="checkbox" 
                            name="agreedToTerms"
                            checked={formData.agreedToTerms}
                            onChange={handleChange}
                            className="mt-1 w-4 h-4 text-teal-600 rounded border-slate-300 focus:ring-teal-500"
                            required
                        />
                        <span className="text-sm text-slate-600 leading-relaxed">
                            I agree to the terms and conditions. I acknowledge that I am fully responsible for the patients I see, the drugs I prescribe, and the medical advice I provide while using this system.
                        </span>
                    </label>
                </div>

                <button 
                    type="submit" 
                    disabled={isLoading}
                    className="w-full py-3.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-medium transition-colors flex items-center justify-center gap-2 disabled:opacity-70 mt-6"
                >
                    {isLoading ? 'Registering...' : 'Complete Registration'}
                </button>
            </form>
        </div>
    );
};
