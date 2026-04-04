
import React from 'react';
import { AlertCircle } from 'lucide-react';

interface FormFieldProps {
    label: string;
    error?: string;
    children: React.ReactNode;
    className?: string;
}

export const FormField: React.FC<FormFieldProps> = ({ label, error, children, className = "" }) => {
    return (
        <div className={className}>
            <label className="block text-xs font-bold text-slate-500 uppercase mb-1">{label}</label>
            {children}
            {error && <div className="text-red-500 text-[10px] mt-1 font-bold flex items-center gap-1"><AlertCircle size={12}/> {error}</div>}
        </div>
    );
};
