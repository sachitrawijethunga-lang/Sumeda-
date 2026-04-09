const fs = require('fs');
let content = fs.readFileSync('/root/emr-production/app/server.ts', 'utf8');

const regex = /const resolveOpenmrsRoleUuid = async[^}]+}[^}]+}[^}]+};/s;
const replacement = `const resolveOpenmrsRoleUuid = async (roleName: string) => {
  if (roleName.toLowerCase() === "doctor") return "81f29db8-9da5-47d9-ae14-81ef791296e8";
  if (roleName.toLowerCase() === "nurse") return "c0ec3115-a6b9-46fd-b8d6-57278b4b8188";
  if (roleName.toLowerCase() === "admin") return "cd09abb8-c7a7-47ae-b0b9-5bf246834d19";
  
  const candidates = [roleName, \`Organizational: \${roleName}\`, "Provider", "Authenticated"];
  try {
    const response = await openmrsRequest(\`/role?v=custom:(uuid,name,display,retired)&limit=100\`);
    if (response.ok) {
      const payload = (await response.json()) as any;
      const roles = Array.isArray(payload.results) ? payload.results.filter((r: any) => !r.retired) : [];
      for (const candidate of candidates) {
        const exact = roles.find((role: any) => (role.name || "").toLowerCase() === candidate.toLowerCase());
        if (exact?.uuid) return exact.uuid;
        const partial = roles.find((role: any) => (role.name || "").toLowerCase().includes(candidate.toLowerCase()));
        if (partial?.uuid) return partial.uuid;
      }
    }
  } catch (e) {
    logger.error("Error resolving role from OpenMRS:", e);
  }
  return "81f29db8-9da5-47d9-ae14-81ef791296e8"; // fallback to Provider
};`;

content = content.replace(regex, replacement);
fs.writeFileSync('/root/emr-production/app/server.ts', content);
