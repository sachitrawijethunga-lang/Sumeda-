export const exportToCSV = <T extends Record<string, unknown>>(
    rows: T[],
    fileName: string
) => {
    if (!Array.isArray(rows) || rows.length === 0) {
        return false;
    }

    if (typeof window === 'undefined' || typeof document === 'undefined') {
        return false;
    }

    const headers = Array.from(
        rows.reduce((set, row) => {
            Object.keys(row || {}).forEach((key) => set.add(key));
            return set;
        }, new Set<string>())
    );

    const escapeCell = (value: unknown) => {
        if (value === null || value === undefined) {
            return '';
        }

        if (typeof value === 'object') {
            const serialized = JSON.stringify(value);
            return `"${serialized.replace(/"/g, '""')}"`;
        }

        const raw = String(value);
        const needsQuotes = /[",\n]/.test(raw);
        if (!needsQuotes) {
            return raw;
        }

        return `"${raw.replace(/"/g, '""')}"`;
    };

    const csvLines = [
        headers.join(','),
        ...rows.map((row) => headers.map((header) => escapeCell(row?.[header])).join(',')),
    ];

    const csvContent = csvLines.join('\n');
    const blob = new Blob(['\ufeff', csvContent], { type: 'text/csv;charset=utf-8;' });

    try {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        return true;
    } catch {
        return false;
    }
};
