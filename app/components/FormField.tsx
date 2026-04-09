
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
            <label className="field-label">{label}</label>
            {children}
            {error && <div className="mt-1 flex items-center gap-1 text-xs font-semibold text-red-600"><AlertCircle size={12}/> {error}</div>}
        </div>
    );
};
