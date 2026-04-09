import React from 'react';
import { X } from 'lucide-react';

interface AppDialogProps {
    title: string;
    description?: string;
    onClose: () => void;
    children: React.ReactNode;
    footer?: React.ReactNode;
    maxWidthClassName?: string;
}

export const AppDialog: React.FC<AppDialogProps> = ({
    title,
    description,
    onClose,
    children,
    footer,
    maxWidthClassName = 'max-w-xl'
}) => {
    const titleId = React.useId();
    const descriptionId = React.useId();
    const panelRef = React.useRef<HTMLDivElement | null>(null);
    const closeButtonRef = React.useRef<HTMLButtonElement | null>(null);

    React.useEffect(() => {
        const handleEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onClose();
            }
        };

        document.addEventListener('keydown', handleEscape);
        return () => document.removeEventListener('keydown', handleEscape);
    }, [onClose]);

    React.useEffect(() => {
        closeButtonRef.current?.focus();
    }, []);

    React.useEffect(() => {
        const panel = panelRef.current;
        if (!panel) {
            return;
        }

        const handleTabKey = (event: KeyboardEvent) => {
            if (event.key !== 'Tab') {
                return;
            }

            const focusable = panel.querySelectorAll<HTMLElement>(
                'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
            );

            if (focusable.length === 0) {
                event.preventDefault();
                return;
            }

            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            const active = document.activeElement as HTMLElement | null;

            if (event.shiftKey && active === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && active === last) {
                event.preventDefault();
                first.focus();
            }
        };

        panel.addEventListener('keydown', handleTabKey);
        return () => panel.removeEventListener('keydown', handleTabKey);
    }, []);

    return (
        <div
            className="dialog-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={description ? descriptionId : undefined}
            onClick={onClose}
        >
            <div ref={panelRef} className={`dialog-panel ${maxWidthClassName}`} onClick={(event) => event.stopPropagation()}>
                <div className="flex items-start justify-between border-b border-slate-100 bg-slate-900 px-6 py-5 text-white">
                    <div>
                        <h3 id={titleId} className="text-xl font-bold tracking-tight">{title}</h3>
                        {description ? <p id={descriptionId} className="mt-1 text-sm text-slate-300">{description}</p> : null}
                    </div>
                    <button ref={closeButtonRef} type="button" onClick={onClose} className="btn-ghost px-2 py-2 text-slate-300 hover:bg-white/10 hover:text-white" aria-label="Close dialog">
                        <X size={20} />
                    </button>
                </div>
                <div className="max-h-[70vh] overflow-y-auto p-6">{children}</div>
                {footer ? <div className="border-t border-slate-100 bg-slate-50 px-6 py-4">{footer}</div> : null}
            </div>
        </div>
    );
};
