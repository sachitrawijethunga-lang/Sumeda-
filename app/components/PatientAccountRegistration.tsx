import React, { useState } from 'react';
import { isValidSriLankanNicOrPassport, validateNicDobAndGenderConsistency } from '../shared/patientIdentity';
import { PasswordInput } from './PasswordInput';
import { PASSWORD_MIN_LENGTH, validatePasswordComplexity } from '../shared/passwordPolicy';
import { ArrowRight, Search, UserPlus } from 'lucide-react';

interface PatientAccountRegistrationProps {
    onBack: () => void;
    onRegisterSuccess: (identifier: string, password: string) => void;
    initialPatientType?: 'EXISTING' | 'NEW';
}

export const PatientAccountRegistration: React.FC<PatientAccountRegistrationProps> = ({ onBack, onRegisterSuccess, initialPatientType }) => {
    const [patientType, setPatientType] = useState<'EXISTING' | 'NEW' | null>(initialPatientType || null);
    const [newPatientStage, setNewPatientStage] = useState<'ACCOUNT' | 'PROFILE'>('ACCOUNT');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [formData, setFormData] = useState({
        fullName: '',
        nic: '',
        dob: '',
        sex: 'Male' as 'Male' | 'Female',
        email: '',
        password: '',
        confirmPassword: '',
        agreedToTerms: false,
    });

    const [profileData, setProfileData] = useState({
        contactNumber: '',
        bloodGroup: 'Unknown',
        occupation: '',
        address: '',
    });

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value, type } = e.target;
        const checked = type === 'checkbox' ? e.target.checked : undefined;
        setFormData(prev => ({
            ...prev,
            [name]: type === 'checkbox' ? checked : value,
        }));
    };

    const normalizedCore = () => {
        const fullName = formData.fullName.trim().replace(/\s+/g, ' ');
        const nic = formData.nic.trim().toUpperCase();
        const email = formData.email.trim().toLowerCase();
        const dob = formData.dob.trim();
        const password = formData.password;
        const confirmPassword = formData.confirmPassword;
        const identifier = email || nic;

        return {
            fullName,
            nic,
            email,
            dob,
            password,
            confirmPassword,
            identifier,
        };
    };

    const validateCommon = (requireDob: boolean): boolean => {
        const normalized = normalizedCore();

        if (!normalized.fullName || !normalized.password) {
            setError('Please fill in all required fields.');
            return false;
        }

        if (!normalized.identifier) {
            setError('Please provide either Email or NIC/Passport.');
            return false;
        }

        if (normalized.fullName.length < 3 || !/^[A-Za-z][A-Za-z\s.'-]{1,99}$/.test(normalized.fullName)) {
            setError('Please enter a valid full name.');
            return false;
        }

        if (normalized.nic && !isValidSriLankanNicOrPassport(normalized.nic)) {
            setError('Enter a valid NIC or passport (e.g. N1234567).');
            return false;
        }

        if (normalized.dob) {
            const dobDate = new Date(normalized.dob);
            if (Number.isNaN(dobDate.getTime()) || dobDate > new Date()) {
                setError('Enter a valid date of birth.');
                return false;
            }

            if (normalized.nic) {
                const consistency = validateNicDobAndGenderConsistency({
                    nicOrPassport: normalized.nic,
                    dob: normalized.dob,
                    sex: formData.sex,
                });
                if (consistency) {
                    setError(consistency);
                    return false;
                }
            }
        }

        if (requireDob && !normalized.dob) {
            setError('Date of birth is required for new patient registration.');
            return false;
        }

        const passwordValidationError = validatePasswordComplexity(normalized.password);
        if (passwordValidationError) {
            setError(passwordValidationError);
            return false;
        }

        if (normalized.password !== normalized.confirmPassword) {
            setError('Passwords do not match.');
            return false;
        }

        if (!formData.agreedToTerms) {
            setError('You must agree to terms and conditions.');
            return false;
        }

        return true;
    };

    const registerAuthUser = async () => {
        const normalized = normalizedCore();
        const response = await fetch('/api/auth/register-patient', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            credentials: 'include',
            body: JSON.stringify({
                fullName: normalized.fullName,
                nic: normalized.nic || undefined,
                dob: normalized.dob || undefined,
                sex: formData.sex || undefined,
                email: normalized.email || undefined,
                password: normalized.password,
                confirmPassword: normalized.confirmPassword,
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
    };

    const handleExistingPatientSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);

        if (!validateCommon(false)) {
            return;
        }

        setIsLoading(true);
        try {
            await registerAuthUser();
            const normalized = normalizedCore();

            const linkRes = await fetch('/api/auth/link-patient', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                credentials: 'include',
                body: JSON.stringify({
                    fullName: normalized.fullName,
                    nic: normalized.nic || undefined,
                    email: normalized.email || undefined,
                    dob: normalized.dob || undefined,
                }),
            });

            if (!linkRes.ok) {
                let message = `Unable to sync existing patient record (${linkRes.status}).`;
                try {
                    const payload = await linkRes.json();
                    if (typeof payload?.error === 'string' && payload.error.trim()) {
                        message = payload.error;
                    }
                } catch {
                    // Ignore parse errors.
                }
                throw new Error(message);
            }

            onRegisterSuccess(normalized.identifier, normalized.password);
        } catch (err: any) {
            setError(err?.message || 'Registration failed. Please try again.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleNewPatientAccountSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);

        if (!validateCommon(false)) {
            return;
        }

        setIsLoading(true);
        try {
            await registerAuthUser();
            setNewPatientStage('PROFILE');
        } catch (err: any) {
            setError(err?.message || 'Registration failed. Please try again.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleNewPatientProfileSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);

        const normalizedContact = profileData.contactNumber.trim();
        if (!normalizedContact || !/^(\+94|0)\d{9}$/.test(normalizedContact.replace(/\s+/g, ''))) {
            setError('Enter a valid contact number (07XXXXXXXX or +94XXXXXXXXX).');
            return;
        }

        setIsLoading(true);
        try {
            const normalized = normalizedCore();

            const patientRes = await fetch('/api/patients', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                credentials: 'include',
                body: JSON.stringify({
                    title: 'Mr.',
                    fullName: normalized.fullName,
                    email: normalized.email || undefined,
                    nic: normalized.nic || undefined,
                    dob: normalized.dob || undefined,
                    sex: formData.sex,
                    contactNumber: normalizedContact,
                    address: profileData.address.trim(),
                    bloodGroup: profileData.bloodGroup,
                    occupation: profileData.occupation.trim(),
                    allergies: [],
                    familyHistory: [],
                    chronicConditions: [],
                    regularMeds: [],
                }),
            });

            if (!patientRes.ok) {
                let message = `Failed to complete profile (${patientRes.status}).`;
                try {
                    const payload = await patientRes.json();
                    if (typeof payload?.error === 'string' && payload.error.trim()) {
                        message = payload.error;
                    }
                } catch {
                    // Ignore parse errors.
                }
                throw new Error(message);
            }

            onRegisterSuccess(normalized.identifier, normalized.password);
        } catch (err: any) {
            setError(err?.message || 'Could not save profile details.');
        } finally {
            setIsLoading(false);
        }
    };

    if (!patientType) {
        return (
            <div className="w-full max-w-2xl mx-auto bg-white p-8 md:p-12 rounded-[40px] shadow-sm border border-slate-100 text-center">
                <button
                    type="button"
                    onClick={onBack}
                    className="text-slate-500 hover:text-slate-800 mb-6 transition-colors text-sm font-semibold"
                >
                    Back to Login
                </button>

                <h2 className="text-3xl font-black text-slate-800 mb-4">Welcome to Deep Diagnostics</h2>
                <p className="text-slate-500 mb-10">To access your patient portal, please tell us if you have visited us before.</p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <button
                        type="button"
                        onClick={() => {
                            setPatientType('EXISTING');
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
                            setPatientType('NEW');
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

                <button
                    type="button"
                    onClick={onBack}
                    className="mt-10 text-slate-400 hover:text-slate-600 font-medium text-sm transition-colors"
                >
                    Back to Login
                </button>
            </div>
        );
    }

    const isExisting = patientType === 'EXISTING';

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
                <h2 className="text-2xl font-bold text-slate-800">{isExisting ? 'Existing Patient Verification' : (newPatientStage === 'ACCOUNT' ? 'New Patient Registration' : 'Complete Your Profile')}</h2>
                <p className="text-slate-500 mt-2">
                    {isExisting
                        ? 'Create your account and sync your existing clinic record'
                        : (newPatientStage === 'ACCOUNT'
                            ? 'Create your patient portal account'
                            : 'Add your contact number, blood group, occupation, and residential address')}
                </p>
            </div>

            {error && (
                <div className="mb-6 p-4 bg-red-50 text-red-700 rounded-xl border border-red-100 text-sm font-medium">
                    {error}
                </div>
            )}

            {isExisting || newPatientStage === 'ACCOUNT' ? (
            <form onSubmit={isExisting ? handleExistingPatientSubmit : handleNewPatientAccountSubmit} className="space-y-4">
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
                    <label className="block text-sm font-medium text-slate-700 mb-1">Email *</label>
                    <input
                        type="email"
                        name="email"
                        value={formData.email}
                        onChange={handleChange}
                        className="w-full p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all"
                    />
                    <div className="text-[11px] text-slate-500 mt-1">Provide Email or NIC/Passport. Either one is required.</div>
                </div>

                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Date of Birth {isExisting ? '(Optional)' : '*'}</label>
                    <input
                        type="date"
                        name="dob"
                        value={formData.dob}
                        onChange={handleChange}
                        className="w-full p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all"
                        max={new Date().toISOString().split('T')[0]}
                        required={!isExisting}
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
                    {isLoading ? 'Processing...' : (isExisting ? 'Create Account and Link' : 'Continue')}
                </button>

                <button
                    type="button"
                    onClick={() => {
                        setError(null);
                        setPatientType(isExisting ? 'NEW' : 'EXISTING');
                    }}
                    className="w-full py-2.5 border border-slate-200 rounded-xl text-slate-700 hover:bg-slate-50 transition-all text-sm font-semibold"
                >
                    {isExisting ? 'I am a New Patient' : 'I am an Existing Patient'}
                </button>
            </form>
            ) : (
            <form onSubmit={handleNewPatientProfileSubmit} className="space-y-4">
                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Contact Number *</label>
                    <input
                        type="tel"
                        value={profileData.contactNumber}
                        onChange={(e) => setProfileData(prev => ({ ...prev, contactNumber: e.target.value }))}
                        className="w-full p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all"
                        placeholder="07XXXXXXXX"
                        required
                    />
                </div>

                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Blood Group</label>
                    <select
                        value={profileData.bloodGroup}
                        onChange={(e) => setProfileData(prev => ({ ...prev, bloodGroup: e.target.value }))}
                        className="w-full p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all bg-white"
                    >
                        <option>Unknown</option>
                        <option>O+</option><option>A+</option><option>B+</option><option>AB+</option>
                        <option>O-</option><option>A-</option><option>B-</option><option>AB-</option>
                    </select>
                </div>

                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Occupation</label>
                    <input
                        type="text"
                        value={profileData.occupation}
                        onChange={(e) => setProfileData(prev => ({ ...prev, occupation: e.target.value }))}
                        className="w-full p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all"
                    />
                </div>

                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Residential Address</label>
                    <textarea
                        value={profileData.address}
                        onChange={(e) => setProfileData(prev => ({ ...prev, address: e.target.value }))}
                        className="w-full p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all min-h-[90px]"
                    />
                </div>

                <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-3.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl font-semibold transition-colors disabled:opacity-70"
                >
                    {isLoading ? 'Saving...' : 'Complete Registration'}
                </button>
            </form>
            )}
        </div>
    );
};
