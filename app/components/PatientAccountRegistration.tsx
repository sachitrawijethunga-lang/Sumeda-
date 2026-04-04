import React, { useState } from 'react';
import { isValidSriLankanNicOrPassport, validateNicDobAndGenderConsistency } from '../shared/patientIdentity';
import { PasswordInput } from './PasswordInput';
import { PASSWORD_MIN_LENGTH, validatePasswordComplexity } from '../shared/passwordPolicy';

interface PatientAccountRegistrationProps {
    onBack: () => void;
    onRegisterSuccess: (email: string, password: string) => void;
}

export const PatientAccountRegistration: React.FC<PatientAccountRegistrationProps> = ({ onBack, onRegisterSuccess }) => {
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [formData, setFormData] = useState({
        fullName: '',
        nic: '',
        dob: '',
        sex: 'Male',
        email: '',
        password: '',
        confirmPassword: '',
        agreedToTerms: false,
    });

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value, type } = e.target;
        const checked = type === 'checkbox' ? e.target.checked : undefined;
        setFormData(prev => ({
            ...prev,
            [name]: type === 'checkbox' ? checked : value,
        }));
    };

    const handleRegister = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);

        const normalizedFullName = formData.fullName.trim().replace(/\s+/g, ' ');
        const normalizedNic = formData.nic.trim().toUpperCase();
        const normalizedDob = formData.dob.trim();
        const normalizedSex = formData.sex;
        const normalizedEmail = formData.email.trim().toLowerCase();
        const normalizedPassword = formData.password;
        const normalizedConfirmPassword = formData.confirmPassword;

        if (!normalizedFullName || !normalizedEmail || !normalizedPassword) {
            setError('Please fill in all required fields.');
            return;
        }

        if (normalizedFullName.length < 3 || !/^[A-Za-z][A-Za-z\s.'-]{1,99}$/.test(normalizedFullName)) {
            setError('Please enter a valid full name.');
            return;
        }

        if (normalizedNic) {
            if (!isValidSriLankanNicOrPassport(normalizedNic)) {
                setError('Enter a valid NIC or passport (e.g. N1234567).');
                return;
            }

            if (!normalizedDob) {
                setError('Date of birth is required when NIC is provided.');
                return;
            }

            const nicConsistencyError = validateNicDobAndGenderConsistency({
                nicOrPassport: normalizedNic,
                dob: normalizedDob,
                sex: normalizedSex,
            });
            if (nicConsistencyError) {
                setError(nicConsistencyError);
                return;
            }
        } else if (normalizedDob) {
            const dobDate = new Date(normalizedDob);
            if (Number.isNaN(dobDate.getTime()) || dobDate > new Date()) {
                setError('Enter a valid date of birth.');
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

        if (!formData.agreedToTerms) {
            setError('You must agree to terms and conditions.');
            return;
        }

        setIsLoading(true);

        try {
            const response = await fetch('/api/auth/register-patient', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                credentials: 'include',
                body: JSON.stringify({
                    fullName: normalizedFullName,
                    nic: normalizedNic || undefined,
                    dob: normalizedDob || undefined,
                    sex: normalizedSex || undefined,
                    email: normalizedEmail,
                    password: normalizedPassword,
                    confirmPassword: normalizedConfirmPassword,
                    agreedToTerms: formData.agreedToTerms,
                }),
            });

            if (!response.ok) {
                let message = `Patient registration failed (${response.status}).`;
                try {
                    const payload = await response.json();
                    if (payload?.error) {
                        message = payload.error;
                    }
                } catch {
                    // Ignore JSON parsing issues from non-JSON error responses.
                }
                throw new Error(message);
            }

            onRegisterSuccess(normalizedEmail, normalizedPassword);
        } catch (err: any) {
            setError(err?.message || 'Registration failed. Please try again.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="w-full max-w-md mx-auto">
            <button
                type="button"
                onClick={onBack}
                className="text-slate-500 hover:text-slate-800 mb-6 transition-colors text-sm font-semibold"
            >
                Back to Login
            </button>

            <div className="text-center mb-8">
                <h2 className="text-2xl font-bold text-slate-800">Patient Registration</h2>
                <p className="text-slate-500 mt-2">Create your patient portal account</p>
            </div>

            {error && (
                <div className="mb-6 p-4 bg-red-50 text-red-700 rounded-xl border border-red-100 text-sm font-medium">
                    {error}
                </div>
            )}

            <form onSubmit={(e) => { e.preventDefault(); handleRegister(e); }} className="space-y-4">
                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Full Name *</label>
                    <input
                        type="text"
                        name="fullName"
                        value={formData.fullName}
                        onChange={handleChange}
                        className="w-full p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all"
                        required
                    />
                </div>

                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">NIC / Passport (Optional)</label>
                    <input
                        type="text"
                        name="nic"
                        value={formData.nic}
                        onChange={handleChange}
                        className="w-full p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all"
                    />
                </div>

                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Date of Birth {formData.nic.trim() ? '*' : '(Optional)'}</label>
                    <input
                        type="date"
                        name="dob"
                        value={formData.dob}
                        onChange={handleChange}
                        className="w-full p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all"
                        max={new Date().toISOString().split('T')[0]}
                        required={!!formData.nic.trim()}
                    />
                </div>

                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Biological Sex</label>
                    <select
                        name="sex"
                        value={formData.sex}
                        onChange={(e) => setFormData(prev => ({ ...prev, sex: e.target.value as 'Male' | 'Female' }))}
                        className="w-full p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all bg-white"
                    >
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                    </select>
                </div>

                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Email *</label>
                    <input
                        type="email"
                        name="email"
                        value={formData.email}
                        onChange={handleChange}
                        className="w-full p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all"
                        required
                    />
                </div>

                <div>
                    <PasswordInput
                        name="password"
                        label="Password *"
                        value={formData.password}
                        onChange={handleChange}
                        required
                        minLength={PASSWORD_MIN_LENGTH}
                        autoComplete="new-password"
                    />
                </div>

                <div>
                    <PasswordInput
                        name="confirmPassword"
                        label="Confirm Password *"
                        value={formData.confirmPassword}
                        onChange={handleChange}
                        required
                        minLength={PASSWORD_MIN_LENGTH}
                        autoComplete="new-password"
                    />
                </div>

                <label className="flex items-start gap-3 cursor-pointer p-3 bg-slate-50 border border-slate-200 rounded-xl">
                    <input
                        type="checkbox"
                        name="agreedToTerms"
                        checked={formData.agreedToTerms}
                        onChange={handleChange}
                        className="mt-1 w-4 h-4 text-teal-600 rounded border-slate-300 focus:ring-teal-500"
                        required
                    />
                    <span className="text-sm text-slate-600 leading-relaxed">
                        I agree to terms and conditions for the patient portal.
                    </span>
                </label>

                <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-3.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl font-semibold transition-colors disabled:opacity-70"
                >
                    {isLoading ? 'Creating account...' : 'Create Patient Account'}
                </button>
            </form>
        </div>
    );
};
