
import React from 'react';

interface VitalsInputProps {
    label: string;
    unit: string;
    value: number | string | undefined;
    onChange?: (val: any) => void;
    onBlur?: () => void;
    disabled?: boolean;
    step?: string;
    type?: string;
    min?: number;
    max?: number;
    error?: string;
}

export const VitalsInput: React.FC<VitalsInputProps> = ({ label, unit, value, onChange, onBlur, disabled, step = "1", type, min, max, error }) => (
    <div className="space-y-2">
        <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">{label} ({unit})</label>
        <input 
            type={type || (typeof value === 'number' ? 'number' : 'text')}
            step={step}
            min={min}
            max={max}
            disabled={disabled}
            onBlur={onBlur}
            className={`w-full rounded-xl border p-3 text-sm font-bold outline-none transition-all ${disabled ? 'bg-slate-50 border-slate-100 text-slate-400' : error ? 'border-red-400 bg-red-50 text-slate-900 focus:border-red-500 focus:ring-4 focus:ring-red-50' : 'border-slate-200 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 text-slate-900'}`} 
            value={value || ''} 
            onChange={e => {
                if (type === 'number' || typeof value === 'number') {
                    const raw = e.target.value;
                    if (raw === '') {
                        onChange?.(undefined);
                        return;
                    }
                    onChange?.(Number(raw));
                    return;
                }
                onChange?.(e.target.value);
            }} 
        />
        {error && <p className="text-[10px] font-semibold text-red-600">{error}</p>}
    </div>
);
