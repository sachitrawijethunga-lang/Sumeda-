import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

type PasswordInputProps = {
    id?: string;
    name?: string;
    label: string;
    value: string;
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
    required?: boolean;
    minLength?: number;
    placeholder?: string;
    className?: string;
    inputClassName?: string;
    error?: string | null;
    autoComplete?: 'current-password' | 'new-password';
};

export const PasswordInput: React.FC<PasswordInputProps> = ({
    id,
    name,
    label,
    value,
    onChange,
    required,
    minLength,
    placeholder,
    className,
    inputClassName,
    error,
    autoComplete = 'current-password',
}) => {
    const [visible, setVisible] = useState(false);

    return (
        <div className={className}>
            <label htmlFor={id} className="block text-sm font-medium text-slate-700 mb-1">{label}</label>
            <div className="relative">
                <input
                    id={id}
                    name={name}
                    type={visible ? 'text' : 'password'}
                    value={value}
                    onChange={onChange}
                    className={inputClassName || 'w-full p-3 pr-12 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition-all'}
                    required={required}
                    minLength={minLength}
                    placeholder={placeholder}
                    autoComplete={autoComplete}
                />
                <button
                    type="button"
                    onClick={() => setVisible((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label={visible ? 'Hide password' : 'Show password'}
                >
                    {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
            </div>
            {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
        </div>
    );
};
