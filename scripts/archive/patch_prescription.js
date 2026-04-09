const fs = require('fs');

let content = fs.readFileSync('/root/emr-production/app/components/PrescriptionSection.tsx', 'utf8');

const hookInserts = `
    const [interactionWarning, setInteractionWarning] = React.useState<string | null>(null);
    const [isSearchingDrugs, setIsSearchingDrugs] = React.useState(false);
    const [remoteDrugOptions, setRemoteDrugOptions] = React.useState<string[]>([]);

    const fetchLocalDrugOptions = React.useCallback(async (term: string) => {
        const needle = term.trim();
        if (needle.length < 2) {
            setRemoteDrugOptions([]);
            return;
        }
        setIsSearchingDrugs(true);
        try {
            const response = await fetch(\`/api/inventory/formulary?q=\${encodeURIComponent(needle)}&limit=25\`, { credentials: 'include' });
            if (response.ok) {
                const payload = await response.json();
                const opts = Array.isArray(payload?.data)
                    ? payload.data
                        .map((item: any) => String(item?.genericName || '').trim())
                        .filter((value: string) => value.length > 0)
                    : [];
                setRemoteDrugOptions(Array.from(new Set(opts)).slice(0, 50));
            }
        } catch {
            setRemoteDrugOptions([]);
        } finally {
            setIsSearchingDrugs(false);
        }
    }, []);

    const combinedOptions = Array.from(new Set([
        ...(localFormulary || []).map(d => \`\${d.name} \${d.strength}\`),
        ...remoteDrugOptions
    ])).sort();
`;

content = content.replace("    const [interactionWarning, setInteractionWarning] = React.useState<string | null>(null);", hookInserts);

const searchableSelectJSX = `<SearchableSelect 
                    options={combinedOptions} 
                    value={selectedDrugName} 
                    onChange={setSelectedDrugName} 
                    onSearchTermChange={fetchLocalDrugOptions}
                    isLoading={isSearchingDrugs}
                    placeholder="Select drug..." 
                    allowCustom={true} 
                    onCustomAdd={(n) => setLocalFormulary(prev => [...prev, { id: Date.now().toString(), name: n, form: 'Generic', strength: '-', stockQuantity: 0, purchasePrice: 0, sellingPrice: 0, expiryDate: '', active: true }])} 
                />`;

content = content.replace(/<SearchableSelect[\s\S]*?onCustomAdd=\{\(n\).*?\n\s*\/>/g, searchableSelectJSX);

fs.writeFileSync('/root/emr-production/app/components/PrescriptionSection.tsx', content);
