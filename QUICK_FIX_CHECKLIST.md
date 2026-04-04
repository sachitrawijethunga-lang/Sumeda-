# Quick Security Fixes Checklist
# Fix these within 1 week to reduce security risk by 70%

## ✅ COMPLETED (Ready to Implement)
- [x] Create lib/env-config.ts (strict environment validation)
- [x] Create .env.example (document required configuration)

## 🔴 CRITICAL IMMEDIATE (0-2 hours each)

### 1. Regenerate JWT Secret
```bash
# Run this to generate a strong secret
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Output example:
# a7f3c9d2e1b4f6a8c2d5e7f9b1d3a5c7e9f2a4b6c8d0e2f4a6b8c0e2f4a6b8

# Update .env:
JWT_SECRET="<paste-output-here>"
```

### 2. Update OPENMRS API Password
```bash
# Change in OpenMRS UI: Admin Settings → Users → admin → Reset Password
# Then update .env:
OPENMRS_API_PASSWORD="<new-password>"
```

### 3. Commit .env.example to Git
```bash
git add .env.example
git commit -m "docs: add environment configuration documentation"
```

## 🟠 HIGH PRIORITY (1-3 hours each)

### 4. Add CSRF Protection
```bash
npm install csurf
npm install --save-dev @types/csurf
```

### 5. Fix SQL Injection in Regex Queries
Location: server.ts queryConceptsFromPostgres()
Search for: "REGEXP_REPLACE"
Replace regex pattern with escaped version

### 6. Add UUID Validation to All Path Parameters
```bash
# Find all app.patch, app.delete, app.put routes
# Add: validateUuidParam("paramName")
```

### 7. Add HTTPS Enforcement
Add to server startup:
```typescript
if (process.env.NODE_ENV === "production") {
  app.use((req, res, next) => {
    if (req.header("x-forwarded-proto") !== "https") {
      res.redirect(301, `https://${req.header("host")}${req.originalUrl}`);
    } else {
      next();
    }
  });
}
```

### 8. Fix Audit Log Failure Handling
Escalate from warn to error, add alerting

## 🟡 MEDIUM (2-5 hours each)

### 9. Add Rate Limiting on Read Operations
Apply to /api/patients and /api/formulary endpoints

### 10. Add Decrypt Audit Log Failures
Implement retry with exponential backoff

## 📊 Progress Tracking

```
Week 1: [████████░░] Items 1-6 (Critical)
Week 2: [██████░░░░] Items 7-8 (High)
Week 3: [████░░░░░░] Items 9-10 (Medium)
```

## 🚨 BLOCKING REQUIREMENTS FOR PRODUCTION DEPLOY

- [ ] JWT Secret changed from placeholder
- [ ] OPENMRS_API_PASSWORD rotated
- [ ] CORS_ORIGIN configured with exact domains
- [ ] NODE_ENV="production"
- [ ] AUTH_STRATEGY="openmrs-standard"
- [ ] HTTPS enforced (redirect HTTP to HTTPS)
- [ ] All .env defaults removed
- [ ] Audit logging failures escalated to ERROR
