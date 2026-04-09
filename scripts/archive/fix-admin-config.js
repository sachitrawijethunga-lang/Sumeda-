const fs = require('fs');

let content = fs.readFileSync('/root/emr-production/app/components/AdminConfig.tsx', 'utf8');

const configSectionStr = `    const ConfigSection = ({ title, icon: Icon, children }: any) => (
        <div className="bg-white p-8 rounded-[40px] shadow-sm border border-slate-100">
            <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-8 flex items-center gap-2 border-b border-slate-50 pb-4">
                <Icon size={18} className="text-teal-600" /> {title}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {children}
            </div>
        </div>
    );`;

const toggleItemStr = `    const ToggleItem = ({ label, active, onClick }: any) => (
        <button 
            type="button"
            onClick={async (e) => {
                e.preventDefault();
                await onClick();
            }}
            className={\`flex items-center justify-between p-4 rounded-2xl border-2 transition-all \${active ? 'border-teal-500 bg-teal-50/30 text-teal-900' : 'border-slate-100 text-slate-400 hover:border-slate-200'}\`}
        >
            <span className="font-semibold text-sm">{label}</span>
            <div className={\`w-12 h-6 rounded-full p-1 transition-all \${active ? 'bg-teal-500' : 'bg-slate-200'}\`}>
                <div className={\`w-4 h-4 rounded-full bg-white shadow-sm transition-all \${active ? 'translate-x-6' : ''}\`} />
            </div>
        </button>
    );`;


// Remove them from inside AdminConfig
content = content.replace(configSectionStr, '');
content = content.replace(toggleItemStr, '');

// Prepend them to the file after imports
const fixedTop = `
const ConfigSection = ({ title, icon: Icon, children }: any) => (
    <div className="bg-white p-8 rounded-[40px] shadow-sm border border-slate-100">
        <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-8 flex items-center gap-2 border-b border-slate-50 pb-4">
            {Icon && <Icon size={18} className="text-teal-600" />} {title}
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {children}
        </div>
    </div>
);

const ToggleItem = ({ label, active, onClick }: any) => (
    <button 
        type="button"
        onClick={async (e) => {
            e.preventDefault();
            await onClick();
        }}
        className={\`flex items-center justify-between p-4 rounded-2xl border-2 transition-all \${active ? 'border-teal-500 bg-teal-50/30 text-teal-900' : 'border-slate-100 text-slate-400 hover:border-slate-200'}\`}
    >
        <span className="font-semibold text-sm">{label}</span>
        <div className={\`w-12 h-6 rounded-full p-1 transition-all \${active ? 'bg-teal-500' : 'bg-slate-200'}\`}>
            <div className={\`w-4 h-4 rounded-full bg-white shadow-sm transition-all \${active ? 'translate-x-6' : ''}\`} />
        </div>
    </button>
);
`;

content = content.replace('export const AdminConfig: React.FC<AdminConfigProps> = ({ config, onSave, drugStocks, doctors }) => {', fixedTop + '\nexport const AdminConfig: React.FC<AdminConfigProps> = ({ config, onSave, drugStocks, doctors }) => {');

fs.writeFileSync('/root/emr-production/app/components/AdminConfig.tsx', content);

