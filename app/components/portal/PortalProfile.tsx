
import React from 'react';
import { Patient } from '../../types';
import { User, Phone, Mail, MapPin, Heart, Save, Pencil, X } from 'lucide-react';
import { calculateAge } from '../../constants';
import { isValidSriLankanNicOrPassport, validateNicDobAndGenderConsistency } from '../../shared/patientIdentity';
import { PasswordInput } from '../PasswordInput';
import { PASSWORD_MIN_LENGTH, validatePasswordComplexity } from '../../shared/passwordPolicy';

interface PortalProfileProps {
    patient: Patient;
    onSave: (patient: Patient) => Promise<void> | void;
    onResetPassword: (payload: { currentPassword: string; newPassword: string; confirmPassword: string }) => Promise<void> | void;
}

export const PortalProfile: React.FC<PortalProfileProps> = ({ patient, onSave, onResetPassword }) => {
    const [isEditing, setIsEditing] = React.useState(false);
    const [isSaving, setIsSaving] = React.useState(false);
    const [saveError, setSaveError] = React.useState<string | null>(null);
    const [passwordError, setPasswordError] = React.useState<string | null>(null);
    const [passwordSuccess, setPasswordSuccess] = React.useState<string | null>(null);
    const [isResettingPassword, setIsResettingPassword] = React.useState(false);
    const [passwordForm, setPasswordForm] = React.useState({
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
    });
    const [formData, setFormData] = React.useState({
        contactNumber: patient.contactNumber || '',
        email: patient.email || '',
        address: patient.address || '',
        occupation: patient.occupation || '',
        nic: patient.nic || '',
        bloodGroup: patient.bloodGroup || 'Unknown',
        dob: patient.dob || '',
        sex: patient.sex || 'Male',
    });

    React.useEffect(() => {
        setFormData({
            contactNumber: patient.contactNumber || '',
            email: patient.email || '',
            address: patient.address || '',
            occupation: patient.occupation || '',
            nic: patient.nic || '',
            bloodGroup: patient.bloodGroup || 'Unknown',
            dob: patient.dob || '',
            sex: patient.sex || 'Male',
        });
    }, [patient]);

    const resetProfileForm = React.useCallback(() => {
        setFormData({
            contactNumber: patient.contactNumber || '',
            email: patient.email || '',
            address: patient.address || '',
            occupation: patient.occupation || '',
            nic: patient.nic || '',
            bloodGroup: patient.bloodGroup || 'Unknown',
            dob: patient.dob || '',
            sex: patient.sex || 'Male',
        });
    }, [patient]);

    const validateProfile = () => {
        const normalizedPhone = formData.contactNumber.trim();
        const normalizedNic = formData.nic.trim();
        const normalizedDob = formData.dob.trim();

        if (normalizedPhone && !/^(\+94|0)\d{9}$/.test(normalizedPhone.replace(/\s+/g, ''))) {
            return 'Use 07XXXXXXXX or +94XXXXXXXXX for phone number.';
        }

        const normalizedEmail = formData.email.trim().toLowerCase();
        if (normalizedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
            return 'Enter a valid email address.';
        }

        if (normalizedNic && !isValidSriLankanNicOrPassport(normalizedNic)) {
            return 'Enter a valid NIC or passport (e.g. N1234567).';
        }

        if (normalizedDob) {
            const dobDate = new Date(normalizedDob);
            if (Number.isNaN(dobDate.getTime()) || dobDate > new Date()) {
                return 'Enter a valid date of birth.';
            }
        }

        const consistencyError = validateNicDobAndGenderConsistency({
            nicOrPassport: normalizedNic,
            dob: normalizedDob,
            sex: formData.sex,
        });
        if (consistencyError) {
            return consistencyError;
        }

        return null;
    };

    const handleSave = async () => {
        setSaveError(null);
        const validationError = validateProfile();
        if (validationError) {
            setSaveError(validationError);
            return;
        }

        try {
            setIsSaving(true);
            await onSave({
                ...patient,
                contactNumber: formData.contactNumber.trim(),
                email: formData.email.trim().toLowerCase(),
                address: formData.address.trim(),
                occupation: formData.occupation.trim(),
                nic: formData.nic.trim(),
                bloodGroup: formData.bloodGroup,
                dob: formData.dob,
                sex: formData.sex as 'Male' | 'Female',
            });
            setIsEditing(false);
        } catch (err: any) {
            setSaveError(err?.message || 'Failed to update profile.');
        } finally {
            setIsSaving(false);
        }
    };

    const handleProfileSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        await handleSave();
    };

    const handlePasswordReset = async () => {
        setPasswordError(null);
        setPasswordSuccess(null);

        if (!passwordForm.currentPassword.trim()) {
            setPasswordError('Current password is required.');
            return;
        }

        const complexityError = validatePasswordComplexity(passwordForm.newPassword);
        if (complexityError) {
            setPasswordError(complexityError);
            return;
        }

        if (passwordForm.newPassword !== passwordForm.confirmPassword) {
            setPasswordError('Passwords do not match.');
            return;
        }

        try {
            setIsResettingPassword(true);
            await onResetPassword(passwordForm);
            setPasswordSuccess('Password updated successfully.');
            setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
        } catch (err: any) {
            setPasswordError(err?.message || 'Password reset failed.');
        } finally {
            setIsResettingPassword(false);
        }
    };

    const handlePasswordSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        await handlePasswordReset();
    };

    const ageLabel = calculateAge(patient.dob || formData.dob);

    return (
        <div className="space-y-8 animate-in fade-in slide-in-from-right-4 duration-500">
            <div className="relative z-10 flex items-center justify-between gap-4">
                <h2 className="text-2xl font-bold text-slate-900 tracking-tight">My Profile</h2>
                {!isEditing ? (
                    <button
                        type="button"
                        onClick={() => {
                            setSaveError(null);
                            setIsEditing(true);
                        }}
                        className="btn-primary px-4 py-2.5"
                    >
                        <Pencil size={16} /> Edit Profile
                    </button>
                ) : (
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => {
                                setSaveError(null);
                                setIsEditing(false);
                                resetProfileForm();
                            }}
                            className="btn-secondary px-4 py-2.5"
                        >
                            <X size={16} /> Cancel
                        </button>
                        <button
                            type="submit"
                            form="patient-portal-profile-form"
                            disabled={isSaving}
                            className="btn-primary bg-emerald-600 px-4 py-2.5 hover:bg-emerald-700"
                        >
                            <Save size={16} /> {isSaving ? 'Saving...' : 'Save'}
                        </button>
                    </div>
                )}
            </div>

            {saveError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700" role="alert">
                    {saveError}
                </div>
            )}
            
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                <div className="lg:col-span-2 space-y-8">
                    <form id="patient-portal-profile-form" onSubmit={handleProfileSubmit} className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm">
                        <div className="flex flex-col md:flex-row gap-8">
                            <div className="w-28 h-28 bg-slate-50 rounded-2xl flex items-center justify-center text-slate-400 border border-slate-100 shrink-0">
                                <User size={48} />
                            </div>
                            <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-4 mb-2">
                                    <h3 className="text-2xl font-bold text-slate-900">{patient.fullName}</h3>
                                    <span className="badge-success">Active Patient</span>
                                </div>
                                <div className="flex flex-wrap gap-6 text-slate-500 font-medium text-sm mb-6">
                                    <div className="flex items-center gap-2">
                                        <User size={16} />
                                        {(isEditing ? formData.sex : patient.sex)} • {ageLabel}
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Heart size={16} />
                                        Blood Group: {isEditing ? formData.bloodGroup : (patient.bloodGroup || 'Not Specified')}
                                    </div>
                                </div>
                                
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div className="space-y-4">
                                        <div className="flex items-center gap-4 text-slate-700">
                                            <div className="w-10 h-10 bg-slate-50 rounded-xl flex items-center justify-center text-slate-400">
                                                <Phone size={18} />
                                            </div>
                                            <div className="w-full">
                                                <div className="text-xs font-semibold text-slate-500">Phone</div>
                                                {isEditing ? (
                                                    <input
                                                        type="tel"
                                                        value={formData.contactNumber}
                                                        onChange={(e) => setFormData(prev => ({ ...prev, contactNumber: e.target.value }))}
                                                        className="field-input mt-1 px-3 py-2 text-sm font-medium"
                                                        placeholder="07XXXXXXXX"
                                                    />
                                                ) : (
                                                    <div className="font-medium text-sm">{patient.contactNumber || 'Not provided'}</div>
                                                )}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-4 text-slate-700">
                                            <div className="w-10 h-10 bg-slate-50 rounded-xl flex items-center justify-center text-slate-400">
                                                <Mail size={18} />
                                            </div>
                                            <div className="w-full">
                                                <div className="text-xs font-semibold text-slate-500">Email</div>
                                                {isEditing ? (
                                                    <input
                                                        type="email"
                                                        value={formData.email}
                                                        onChange={(e) => setFormData(prev => ({ ...prev, email: e.target.value }))}
                                                        className="field-input mt-1 px-3 py-2 text-sm font-medium"
                                                        placeholder="name@example.com"
                                                    />
                                                ) : (
                                                    <div className="font-medium text-sm break-all">{patient.email || 'Not provided'}</div>
                                                )}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-4 text-slate-700">
                                            <div className="w-10 h-10 bg-slate-50 rounded-xl flex items-center justify-center text-slate-400">
                                                <User size={18} />
                                            </div>
                                            <div className="w-full">
                                                <div className="text-xs font-semibold text-slate-500">NIC</div>
                                                {isEditing ? (
                                                    <input
                                                        type="text"
                                                        value={formData.nic}
                                                        onChange={(e) => setFormData(prev => ({ ...prev, nic: e.target.value }))}
                                                        className="field-input mt-1 px-3 py-2 text-sm font-medium"
                                                        placeholder="Optional"
                                                    />
                                                ) : (
                                                    <div className="font-medium text-sm">{patient.nic || 'Not provided'}</div>
                                                )}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-4 text-slate-700">
                                            <div className="w-10 h-10 bg-slate-50 rounded-xl flex items-center justify-center text-slate-400">
                                                <Heart size={18} />
                                            </div>
                                            <div className="w-full">
                                                <div className="text-xs font-semibold text-slate-500">Blood Group</div>
                                                {isEditing ? (
                                                    <select
                                                        value={formData.bloodGroup}
                                                        onChange={(e) => setFormData(prev => ({ ...prev, bloodGroup: e.target.value }))}
                                                        className="field-input mt-1 bg-white px-3 py-2 text-sm font-medium"
                                                    >
                                                        <option>Unknown</option>
                                                        <option>O+</option><option>A+</option><option>B+</option><option>AB+</option>
                                                        <option>O-</option><option>A-</option><option>B-</option><option>AB-</option>
                                                    </select>
                                                ) : (
                                                    <div className="font-medium text-sm">{patient.bloodGroup || 'Not Specified'}</div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="space-y-4">
                                        <div className="flex items-center gap-4 text-slate-700">
                                            <div className="w-10 h-10 bg-slate-50 rounded-xl flex items-center justify-center text-slate-400">
                                                <User size={18} />
                                            </div>
                                            <div className="w-full">
                                                <div className="text-xs font-semibold text-slate-500">Birthday</div>
                                                {isEditing ? (
                                                    <input
                                                        type="date"
                                                        value={formData.dob}
                                                        onChange={(e) => setFormData(prev => ({ ...prev, dob: e.target.value }))}
                                                        className="field-input mt-1 px-3 py-2 text-sm font-medium"
                                                        max={new Date().toISOString().split('T')[0]}
                                                    />
                                                ) : (
                                                    <div className="font-medium text-sm">{patient.dob || 'Not provided'}</div>
                                                )}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-4 text-slate-700">
                                            <div className="w-10 h-10 bg-slate-50 rounded-xl flex items-center justify-center text-slate-400">
                                                <User size={18} />
                                            </div>
                                            <div className="w-full">
                                                <div className="text-xs font-semibold text-slate-500">Gender</div>
                                                {isEditing ? (
                                                    <select
                                                        value={formData.sex}
                                                        onChange={(e) => setFormData(prev => ({ ...prev, sex: e.target.value as 'Male' | 'Female' }))}
                                                        className="field-input mt-1 bg-white px-3 py-2 text-sm font-medium"
                                                    >
                                                        <option value="Male">Male</option>
                                                        <option value="Female">Female</option>
                                                    </select>
                                                ) : (
                                                    <div className="font-medium text-sm">{patient.sex}</div>
                                                )}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-4 text-slate-700">
                                            <div className="w-10 h-10 bg-slate-50 rounded-xl flex items-center justify-center text-slate-400">
                                                <MapPin size={18} />
                                            </div>
                                            <div className="w-full">
                                                <div className="text-xs font-semibold text-slate-500">Address</div>
                                                {isEditing ? (
                                                    <textarea
                                                        value={formData.address}
                                                        onChange={(e) => setFormData(prev => ({ ...prev, address: e.target.value }))}
                                                        className="field-input mt-1 min-h-[80px] px-3 py-2 text-sm font-medium"
                                                    />
                                                ) : (
                                                    <div className="font-medium text-sm">{patient.address || 'Not provided'}</div>
                                                )}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-4 text-slate-700">
                                            <div className="w-10 h-10 bg-slate-50 rounded-xl flex items-center justify-center text-slate-400">
                                                <User size={18} />
                                            </div>
                                            <div className="w-full">
                                                <div className="text-xs font-semibold text-slate-500">Occupation</div>
                                                {isEditing ? (
                                                    <input
                                                        type="text"
                                                        value={formData.occupation}
                                                        onChange={(e) => setFormData(prev => ({ ...prev, occupation: e.target.value }))}
                                                        className="field-input mt-1 px-3 py-2 text-sm font-medium"
                                                        placeholder="Optional"
                                                    />
                                                ) : (
                                                    <div className="font-medium text-sm">{patient.occupation || 'Not provided'}</div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </form>
                </div>

                <div className="space-y-8">
                    <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm">
                        <h4 className="mb-4 text-sm font-semibold text-slate-500">Security</h4>
                        <p className="text-sm text-slate-500 mb-4">Change your password from the patient details section.</p>

                        {passwordError && (
                            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 mb-3" role="alert">
                                {passwordError}
                            </div>
                        )}

                        {passwordSuccess && (
                            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 mb-3" role="status">
                                {passwordSuccess}
                            </div>
                        )}

                        <form onSubmit={handlePasswordSubmit} className="space-y-3">
                            <PasswordInput
                                id="portal-current-password"
                                label="Current Password"
                                value={passwordForm.currentPassword}
                                onChange={(e) => setPasswordForm(prev => ({ ...prev, currentPassword: e.target.value }))}
                                required
                                autoComplete="current-password"
                                inputClassName="field-input px-3 py-2 text-sm font-medium"
                            />
                            <PasswordInput
                                id="portal-new-password"
                                label="New Password"
                                value={passwordForm.newPassword}
                                onChange={(e) => setPasswordForm(prev => ({ ...prev, newPassword: e.target.value }))}
                                required
                                minLength={PASSWORD_MIN_LENGTH}
                                autoComplete="new-password"
                                inputClassName="field-input px-3 py-2 text-sm font-medium"
                            />
                            <PasswordInput
                                id="portal-confirm-password"
                                label="Confirm New Password"
                                value={passwordForm.confirmPassword}
                                onChange={(e) => setPasswordForm(prev => ({ ...prev, confirmPassword: e.target.value }))}
                                required
                                minLength={PASSWORD_MIN_LENGTH}
                                autoComplete="new-password"
                                inputClassName="field-input px-3 py-2 text-sm font-medium"
                            />

                            <button
                                type="submit"
                                disabled={isResettingPassword}
                                className="btn-primary w-full justify-center bg-slate-900 px-4 py-2.5 hover:bg-slate-800"
                            >
                                {isResettingPassword ? 'Updating Password...' : 'Update Password'}
                            </button>
                        </form>
                    </div>

                    <div className="bg-[#102a3a] p-8 rounded-3xl text-white shadow-lg">
                        <h4 className="mb-6 text-sm font-semibold text-slate-400">Medical Summary</h4>
                        <div className="space-y-6">
                            <div>
                                <div className="mb-3 text-xs font-semibold text-rose-300">Allergies</div>
                                <div className="flex flex-wrap gap-2">
                                    {patient.allergies && patient.allergies.length > 0 ? (
                                        patient.allergies.map((a, i) => (
                                            <span key={i} className="bg-white/10 px-3 py-1.5 rounded-lg text-xs font-medium">{a}</span>
                                        ))
                                    ) : (
                                        <span className="text-slate-400 text-sm font-medium">No known allergies</span>
                                    )}
                                </div>
                            </div>
                            <div>
                                <div className="mb-3 text-xs font-semibold text-amber-300">Chronic Conditions</div>
                                <div className="flex flex-wrap gap-2">
                                    {patient.chronicConditions && patient.chronicConditions.length > 0 ? (
                                        patient.chronicConditions.map((c, i) => (
                                            <span key={i} className="bg-white/10 px-3 py-1.5 rounded-lg text-xs font-medium">{c}</span>
                                        ))
                                    ) : (
                                        <span className="text-slate-400 text-sm font-medium">No chronic conditions</span>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};
