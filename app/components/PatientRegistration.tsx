import React, { useState } from 'react';
import { Patient, AdminConfig, Role } from '../types';
import { Save, X } from 'lucide-react';
import { FormField } from './FormField';
import { isValidSriLankanNicOrPassport, validateNicDobAndGenderConsistency } from '../shared/patientIdentity';

type PatientSavePayload = Partial<Patient> & {
    fullName: string;
    dob: string;
    sex: 'Male' | 'Female';
    contactNumber: string;
};

interface PatientRegistrationProps {
    onSave: (patient: PatientSavePayload) => Promise<void> | void;
    onCancel: () => void;
    config: AdminConfig;
    role: Role;
    initialData?: Patient;
}

export const PatientRegistration: React.FC<PatientRegistrationProps> = ({ onSave, onCancel, config, role, initialData }) => {
    const [formData, setFormData] = useState<Partial<Patient>>({
        title: 'Mr.',
        sex: 'Male',
        bloodGroup: 'Unknown',
        ...(initialData || {})
    });
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [submitError, setSubmitError] = useState<string | null>(null);

    const isEdit = !!initialData;

    const validateField = (field: keyof Patient, value: any): string | null => {
        if (field === 'title') {
            return String(value || '').trim() ? null : 'Title is required';
        }

        if (field === 'nic') {
            if (!value) return null;
            if (!isValidSriLankanNicOrPassport(String(value))) return 'Enter a valid NIC or passport (e.g. N1234567)';
            return null;
        }

        if (field === 'fullName') {
            const name = String(value || '').trim();
            if (!name) return 'Full name is required';
            if (/\d/.test(name)) return 'Names cannot contain numbers';
            if (name.length < 3) return 'Full name must be at least 3 characters';
            return null;
        }

        if (field === 'email') {
            const email = String(value || '').trim();
            if (!email) return null;
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter a valid email address';
            return null;
        }

        if (field === 'contactNumber') {
            const phone = String(value || '').replace(/\s+/g, '');
            if (!phone) return 'Contact number is required';
            if (!/^(\+94|0)\d{9}$/.test(phone)) return 'Use 07XXXXXXXX or +94XXXXXXXXX';
            return null;
        }

        if (field === 'dob') {
            if (!value) return 'Date of Birth is required';
            const d = new Date(String(value));
            if (Number.isNaN(d.getTime())) return 'Enter a valid date';
            if (d > new Date()) return 'Date of Birth cannot be in the future';

            const consistencyError = validateNicDobAndGenderConsistency({
                nicOrPassport: formData.nic,
                dob: String(value || ''),
                sex: formData.sex,
            });
            if (consistencyError) return consistencyError;

            return null;
        }

        if (field === 'sex') {
            const consistencyError = validateNicDobAndGenderConsistency({
                nicOrPassport: formData.nic,
                dob: formData.dob,
                sex: String(value || ''),
            });
            if (consistencyError) return consistencyError;
            return null;
        }

        return null;
    };

    const validate = () => {
        const newErrors: Record<string, string> = {};
        
        // 1. Title Validation
        if (!String(formData.title || '').trim()) {
            newErrors.title = "Title is required";
        }

        // 2. NIC Validation (Sri Lankan standard or Passport)
        if (formData.nic && !isValidSriLankanNicOrPassport(formData.nic)) {
            newErrors.nic = "Enter a valid NIC or passport (e.g. N1234567)";
        }

        // 2. Full Name Validation (Strictly no numbers)
        if (!formData.fullName) {
            newErrors.fullName = "Full name is required";
        } else if (/\d/.test(formData.fullName)) {
            newErrors.fullName = "Names cannot contain numbers";
        }

        if (formData.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(formData.email).trim())) {
            newErrors.email = 'Enter a valid email address';
        }

        const emailValue = String(formData.email || '').trim();
        const nicValue = String(formData.nic || '').trim();
        if (!emailValue && !nicValue) {
            newErrors.email = 'Either Email or NIC/Passport is required';
            newErrors.nic = 'Either NIC/Passport or Email is required';
        }

        // 3. Contact Number Validation (Sri Lankan local format)
        if (!formData.contactNumber) {
            newErrors.contactNumber = "Contact number is required";
        } else if (!/^(\+94|0)\d{9}$/.test(formData.contactNumber.replace(/\s+/g, ''))) {
            newErrors.contactNumber = "Use a valid Sri Lankan number (07XXXXXXXX or +94XXXXXXXXX)";
        }

        if (!formData.dob) {
            newErrors.dob = "Date of Birth is required";
        }

        const nicConsistencyError = validateNicDobAndGenderConsistency({
            nicOrPassport: formData.nic,
            dob: formData.dob,
            sex: formData.sex,
        });
        if (nicConsistencyError) {
            if (nicConsistencyError.toLowerCase().includes('gender')) {
                newErrors.sex = nicConsistencyError;
            } else {
                newErrors.dob = nicConsistencyError;
            }
        }

        setErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const handlePatientChange = (field: keyof Patient, value: any) => {
        setFormData(prev => ({ ...prev, [field]: value }));
        // Clear error when user types
        if (errors[field]) {
            setErrors(prev => {
                const updated = { ...prev };
                delete updated[field];
                return updated;
            });
        }
    };

    const handleFieldBlur = (field: keyof Patient) => {
        const message = validateField(field, formData[field]);
        setErrors(prev => {
            const updated = { ...prev };
            if (message) {
                updated[field] = message;
            } else {
                delete updated[field];
            }
            return updated;
        });
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSubmitError(null);
        if (!validate()) return;

        if (isEdit) {
            try {
                await onSave(formData as PatientSavePayload);
            } catch (err: any) {
                setSubmitError(err?.message || 'Failed to save patient details.');
            }
            return;
        }

        const newPatientPayload: PatientSavePayload = {
            ...formData,
            fullName: String(formData.fullName || '').trim(),
            dob: String(formData.dob || '').trim(),
            sex: (formData.sex as 'Male' | 'Female') || 'Male',
            contactNumber: String(formData.contactNumber || '').trim(),
            chronicConditions: [],
            familyHistory: [],
            allergies: [],
            regularMeds: []
        };
        
        try {
            await onSave(newPatientPayload);
        } catch (err: any) {
            const detailList = Array.isArray(err?.details) ? err.details : [];
            const mappedErrors: Record<string, string> = {};

            for (const detail of detailList) {
                const field = typeof detail?.field === 'string' ? detail.field : '';
                const message = typeof detail?.message === 'string' ? detail.message : '';
                if (field && message) {
                    mappedErrors[field] = message;
                }
            }

            if (Object.keys(mappedErrors).length > 0) {
                setErrors(prev => ({ ...prev, ...mappedErrors }));
                setSubmitError(null);
                return;
            }

            setSubmitError(err?.message || 'Could not register patient. Please correct highlighted fields and try again.');
        }
    };

    return (
        <div className="max-w-4xl mx-auto pb-12 animate-in fade-in zoom-in-95 duration-300">
            <div className="mb-8 flex justify-between items-center">
                <div>
                    <h2 className="text-3xl font-black text-slate-800 tracking-tight">{isEdit ? 'Edit Patient Details' : 'Patient Registration'}</h2>
                    <p className="text-slate-500 font-medium">{isEdit ? 'Update existing medical record.' : 'Create a new lifelong medical record.'}</p>
                </div>
                <button type="button" onClick={onCancel} className="p-2 hover:bg-slate-100 rounded-full transition-colors"><X size={24} /></button>
            </div>

            <form onSubmit={(e) => { e.preventDefault(); handleSubmit(e); }} className="space-y-6">
                {submitError && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                        {submitError}
                    </div>
                )}
                <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-200">
                    <h3 className="text-sm font-black text-teal-600 uppercase tracking-widest mb-6 border-b pb-2">Primary Information</h3>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        <FormField label="Title" error={errors.title}>
                            <select 
                                className={`w-full rounded-xl border p-3 outline-none focus:ring-4 focus:ring-teal-50 bg-white ${errors.title ? 'border-red-400 bg-red-50' : 'border-slate-200'}`}
                                value={formData.title || ''} 
                                onChange={e => handlePatientChange('title', e.target.value)}
                                onBlur={() => handleFieldBlur('title')}
                            >
                                <option value="Mr.">Mr.</option>
                                <option value="Mrs.">Mrs.</option>
                                <option value="Miss">Miss</option>
                                <option value="Ms.">Ms.</option>
                                <option value="Rev.">Rev.</option>
                                <option value="Dr.">Dr.</option>
                                <option value="Prof.">Prof.</option>
                                <option value="Dr(Mrs)">Dr(Mrs)</option>
                            </select>
                        </FormField>
                        <FormField label="Full Name (No Numbers)" error={errors.fullName} className="md:col-span-2">
                            <input 
                                type="text" 
                                className={`w-full rounded-xl border p-3 outline-none focus:ring-4 focus:ring-teal-50 transition-all ${errors.fullName ? 'border-red-400 bg-red-50' : 'border-slate-200'}`} 
                                value={formData.fullName || ''} 
                                onChange={e => handlePatientChange('fullName', e.target.value)} 
                                onBlur={() => handleFieldBlur('fullName')}
                                pattern="^[^0-9]*$"
                                title="Names cannot contain numbers"
                            />
                        </FormField>
                        <FormField label="Email Address (Optional)" error={errors.email} className="md:col-span-2">
                            <input
                                type="email"
                                className={`w-full rounded-xl border p-3 outline-none focus:ring-4 focus:ring-teal-50 transition-all ${errors.email ? 'border-red-400 bg-red-50' : 'border-slate-200'}`}
                                value={formData.email || ''}
                                onChange={e => handlePatientChange('email' as keyof Patient, e.target.value)}
                                onBlur={() => handleFieldBlur('email' as keyof Patient)}
                                placeholder="name@example.com"
                            />
                        </FormField>
                        <FormField label="NIC / Passport (Optional)" error={errors.nic}>
                            <input 
                                type="text" 
                                className={`w-full rounded-xl border p-3 outline-none focus:ring-4 focus:ring-teal-50 transition-all ${errors.nic ? 'border-red-400 bg-red-50' : 'border-slate-200'}`} 
                                value={formData.nic || ''} 
                                onChange={e => handlePatientChange('nic', e.target.value)} 
                                onBlur={() => handleFieldBlur('nic')}
                                minLength={8}
                            />
                        </FormField>
                        <FormField label="Date of Birth" error={errors.dob}>
                            <input 
                                type="date" 
                                className={`w-full rounded-xl border p-3 outline-none focus:ring-4 focus:ring-teal-50 transition-all ${errors.dob ? 'border-red-400 bg-red-50' : 'border-slate-200'}`} 
                                value={formData.dob || ''} 
                                onChange={e => handlePatientChange('dob', e.target.value)} 
                                onBlur={() => handleFieldBlur('dob')}
                                max={new Date().toISOString().split('T')[0]}
                            />
                        </FormField>
                        <FormField label="Biological Sex" error={errors.sex}>
                            <select className={`w-full rounded-xl border p-3 outline-none focus:ring-4 focus:ring-teal-50 bg-white ${errors.sex ? 'border-red-400 bg-red-50' : 'border-slate-200'}`} value={formData.sex} onChange={e => handlePatientChange('sex', e.target.value)} onBlur={() => handleFieldBlur('sex')}>
                                <option value="Male">Male</option>
                                <option value="Female">Female</option>
                            </select>
                        </FormField>
                        <FormField label="Contact Number" error={errors.contactNumber}>
                            <input 
                                type="tel" 
                                className={`w-full rounded-xl border p-3 outline-none focus:ring-4 focus:ring-teal-50 transition-all ${errors.contactNumber ? 'border-red-400 bg-red-50' : 'border-slate-200'}`} 
                                value={formData.contactNumber || ''} 
                                onChange={e => handlePatientChange('contactNumber', e.target.value)} 
                                onBlur={() => handleFieldBlur('contactNumber')}
                                title="Use 07XXXXXXXX or +94XXXXXXXXX"
                            />
                        </FormField>
                        <FormField label="Blood Group">
                            <select className="w-full rounded-xl border border-slate-200 p-3 outline-none bg-white" value={formData.bloodGroup} onChange={e => handlePatientChange('bloodGroup', e.target.value)}>
                                <option>Unknown</option>
                                <option>O+</option><option>A+</option><option>B+</option><option>AB+</option>
                                <option>O-</option><option>A-</option><option>B-</option><option>AB-</option>
                            </select>
                        </FormField>
                        <FormField label="Occupation">
                            <input type="text" className="w-full rounded-xl border border-slate-200 p-3 outline-none bg-white" value={formData.occupation || ''} onChange={e => handlePatientChange('occupation', e.target.value)} />
                        </FormField>
                        {config.enableExistingRegNo && (
                            <FormField label="Existing Reg No (Optional)">
                                <input 
                                    type="text" 
                                    className="w-full rounded-xl border border-slate-200 p-3 outline-none bg-white focus:ring-4 focus:ring-teal-50 transition-all" 
                                    value={formData.existingRegNo || ''} 
                                    onChange={e => handlePatientChange('existingRegNo', e.target.value)} 
                                    placeholder="e.g., OLD-1234"
                                />
                            </FormField>
                        )}
                        <FormField label="Residential Address" className="md:col-span-3">
                            <textarea className="w-full rounded-xl border border-slate-200 p-3 outline-none h-24" value={formData.address || ''} onChange={e => handlePatientChange('address', e.target.value)} />
                        </FormField>
                    </div>
                </div>

                <div className="flex justify-end gap-4 pt-4">
                    <button type="button" onClick={onCancel} className="px-8 py-3 border border-slate-300 rounded-xl text-slate-700 font-bold hover:bg-slate-50 transition-colors">Discard</button>
                    <button type="submit" className="px-12 py-3 bg-teal-600 text-white rounded-xl hover:bg-teal-700 flex items-center gap-2 font-black shadow-xl hover:scale-105 active:scale-95 transition-all">
                        <Save size={20} /> {isEdit ? 'Save Changes' : (role === Role.PATIENT ? 'Register & Access Portal' : (role === Role.DOCTOR ? 'Register & Open Consultation' : (role === Role.ADMIN ? 'Register Patient' : 'Register & Open Triage')))}
                    </button>
                </div>
            </form>
        </div>
    );
};