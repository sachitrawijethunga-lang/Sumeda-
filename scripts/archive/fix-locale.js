const fs = require('fs');
let text = fs.readFileSync('/root/emr-production/app/server.ts', 'utf8');

text = text.replace(/AND cn\.voided = false\n\s*AND LOWER\(cn\.name\) ILIKE \$\{searchPattern\}/g, "AND cn.voided = false\n          AND cn.locale = 'en'\n          AND LOWER(cn.name) ILIKE ${searchPattern}");

fs.writeFileSync('/root/emr-production/app/server.ts', text);
