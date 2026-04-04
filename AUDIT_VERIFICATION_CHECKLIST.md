# 🔍 EMR AUDIT - VALIDATION CHECKLIST

## How to Use This Checklist
1. Go through each issue in order
2. Mark ✅ when issue is verified as fixed
3. Test in development environment first
4. Deploy to staging, then production
5. Update this checklist as you progress

---

## 🔴 CRITICAL ISSUES (Must Fix Before Production)

### CRITICAL #1: Hardcoded OpenMRS Credentials
- [ ] File: `server.ts` lines 75-76
- [ ] Issue: Falls back to "admin" if env vars unset
- [ ] Verification:
  ```bash
  # Check if defaults removed
  grep -n "process.env.OPENMRS_API_USERNAME ||" server.ts
  # Should return no results after fix
  ```
- [ ] Status: _______________
- [ ] Assigned To: _______________
- [ ] Target Date: _______________

### CRITICAL #2: Weak JWT Secret
- [ ] File: `.env`
- [ ] Issue: Secret is placeholder "replace-with-strong-random-secret"
- [ ] Fix Required:
  ```bash
  # Generate new secret
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```
- [ ] Status: _______________
- [ ] Verification: Is secret in .env at least 32 characters, hex-encoded? _______________

### CRITICAL #3: Plain-Text Credentials in Version Control
- [ ] File: `.env` (git-ignored file)
- [ ] Issue: Passwords visible in process listings
- [ ] Fix Required:
  - [ ] Rotate OPENMRS admin password
  - [ ] Rotate PostgreSQL password
  - [ ] Ensure `.env` in `.gitignore`
- [ ] Verification: `git status .env` should show "not tracked"
- [ ] Status: _______________

---

## 🟠 HIGH PRIORITY ISSUES (Fix in Week 1)

### HIGH #1: SQL Injection in Regex Queries
- [ ] File: `server.ts` queryConceptsFromPostgres()
- [ ] Issue: REGEXP_REPLACE metacharacters not escaped
- [ ] Lines: ~3860-3920
- [ ] Verification:
  ```bash
  # Search for vulnerable pattern
  grep -n "REGEXP_REPLACE" server.ts | grep -v "quote_regexp"
  # Should return no results after fix
  ```
- [ ] Test Case: Search with `.*` should be escaped or rejected
- [ ] Status: _______________

### HIGH #2: Missing CSRF Protection
- [ ] File: All POST/PATCH/DELETE endpoints
- [ ] Issue: No CSRF tokens validated
- [ ] Required Package: `npm install csurf`
- [ ] Verification:
  ```bash
  # Check if csurf imported
  grep -n "import csurf" server.ts
  # Should find it after fix
  ```
- [ ] Test Case: POST without CSRF token should fail (403)
- [ ] Status: _______________

### HIGH #3: Unvalidated UUID Path Parameters
- [ ] File: Multiple endpoints
- [ ] Issue: validateUuidParam() middleware not applied
- [ ] Find missing validators:
  ```bash
  grep -E "app\.(patch|delete|put).*:id" server.ts | head -10
  # Each should have validateUuidParam
  ```
- [ ] Verification: Try request with invalid UUID format, should return 400
- [ ] Status: _______________

### HIGH #4: Missing Rate Limiting on Read Operations
- [ ] File: `/api/patients`, `/api/formulary` endpoints
- [ ] Issue: No rate limit allows enumeration attacks
- [ ] Required Middleware: `readLimiter`
- [ ] Test Case: Make 501 requests in 15 minutes, should be rate-limited
- [ ] Status: _______________

### HIGH #5: Audit Log Failures Silently Caught
- [ ] File: `server.ts` auditLogger middleware
- [ ] Issue: audit.create() failures only warn, should escalate
- [ ] Verification: Check logs show ERROR level on audit failure
- [ ] Test Case: Disable database, attempt operation, verify error logged
- [ ] Status: _______________

### HIGH #6: No HTTPS Enforcement
- [ ] File: `server.ts` application setup
- [ ] Issue: HTTP requests not redirected in production
- [ ] Required: Add redirect middleware
- [ ] Test Case: Curl `http://server` in production, should get 301 to `https://`
- [ ] Status: _______________

---

## 🟡 MEDIUM PRIORITY ISSUES (Sprint 2)

### MEDIUM #1: No Test Coverage
- [ ] Current Coverage: <5%
- [ ] Target Coverage: 60%
- [ ] Plan:
  - [ ] Add 20% unit tests (schemas, validators)
  - [ ] Add 30% integration tests (critical paths)
  - [ ] Add 10% E2E tests (multi-user scenarios)
- [ ] Verification:
  ```bash
  npm test -- --coverage
  # Should show 60% coverage
  ```
- [ ] Status: _______________

### MEDIUM #2: Monolithic server.ts (5,400 lines)
- [ ] Current Structure: Single file
- [ ] Target Structure: Modular routes/middleware/services
- [ ] Effort: 20+ hours
- [ ] Impact: Maintainability, testability
- [ ] Status: _______________

### MEDIUM #3: Code Duplication in Search Handlers
- [ ] Files: 4 similar search handler functions
- [ ] Fix: Extract to factory function
- [ ] Effort: 3-4 hours
- [ ] QA Plan: Verify all 4 endpoints still work identically
- [ ] Status: _______________

### MEDIUM #4: Missing Timezone Handling
- [ ] Issue: Local timezone assumptions
- [ ] Impact: Appointment scheduling across timezones
- [ ] Fix: Use UTC in database, convert for display
- [ ] Test Case: Schedule appointment as +5:30, verify it in UTC
- [ ] Status: _______________

### MEDIUM #5: Weak Identifier Resolution
- [ ] File: `server.ts` resolveIdentifierType()
- [ ] Issue: Phone regex could match false positives
- [ ] Fix: Add whitelist validation before regex
- [ ] Test Cases:
  - [ ] "+94 7 1234 5678" → should parse correctly
  - [ ] "invalid!!!!" → should reject
  - [ ] "+94" alone → should reject
- [ ] Status: _______________

---

## 📦 ORGANIZATION ISSUES (Refactor in Weeks 4-8)

### ORG #1: Configuration Scattered Across Code
- [ ] Create: `config/` module
- [ ] Extract all magic numbers (30min JWT, 12 rounds bcrypt)
- [ ] Document why each value
- [ ] Status: _______________

### ORG #2: Settings in JSONB Without Validation
- [ ] Create dedicated tables for:
  - [ ] doctor_schedules
  - [ ] admin_config
  - [ ] medication_inventory
- [ ] Add Prisma models
- [ ] Create migrations
- [ ] Status: _______________

### ORG #3: Helper Functions Scattered
- [ ] Extract to `lib/utils.ts`
- [ ] Extract drug logic to `lib/openmrs-concepts.ts`
- [ ] Extract formatters to `lib/formatters.ts`
- [ ] Status: _______________

### ORG #4: No Constants File
- [ ] Create `constants/auth.ts`
- [ ] Create `constants/openmrs.ts`
- [ ] Create `constants/queue.ts`
- [ ] Document each constant
- [ ] Status: _______________

### ORG #5: Missing Config Module
- [ ] Create `lib/config.ts`
- [ ] Validate all env vars with Zod
- [ ] Load on startup
- [ ] Throw error if invalid
- [ ] Status: _______________

---

## ❌ VALIDATION GAPS (Add Missing Validations)

### GAP #1: No Duplicate Email Prevention
- [ ] Issue: Staff can register with existing email
- [ ] Fix:
  - [ ] Add UNIQUE constraint on user_account(email)
  - [ ] Check before insert
  - [ ] Return 409 for duplicate
- [ ] Test: Try register with existing email, should fail
- [ ] Status: _______________

### GAP #2: Inventory Race Condition
- [ ] Issue: Concurrent updates can create negative stock
- [ ] Fix: Add optimistic locking (version column)
- [ ] Test: Two updates simultaneously, one should fail
- [ ] Status: _______________

### GAP #3: DOB Validation Missing
- [ ] Issue: Birth dates can be in future
- [ ] Fix: Add `.refine() to check date <= today`
- [ ] Test: Try register with future DOB, should fail
- [ ] Status: _______________

### GAP #4: Queue Number Overflow
- [ ] Issue: Queue numbers can grow unbounded
- [ ] Fix: Add MAX_QUEUE_SIZE check
- [ ] Test: Try queue number > 999, should fail
- [ ] Status: _______________

### GAP #5: No OpenMRS API Fallback
- [ ] Issue: If OpenMRS down, all searches fail
- [ ] Fix: Cache recent queries, return stale data
- [ ] Test: Kill OpenMRS, verify fallback works
- [ ] Status: _______________

### GAP #6: No Failed Login Audit
- [ ] Issue: failed logins not logged
- [ ] Fix: Log failed attempts with IP
- [ ] Test: Failed login should appear in audit log
- [ ] Status: _______________

### GAP #7: Patient Delete Not Authorized
- [ ] Issue: Any user can delete any patient
- [ ] Fix: Check authUser.patientId === patientId || ADMIN
- [ ] Test: User tries to delete other's record, should fail
- [ ] Status: _______________

### GAP #8: Array Query Parameters Not Validated
- [ ] Issue: `?limit[]=abc` could bypass validation
- [ ] Fix: Reject array values for scalar parameters
- [ ] Test: `.../patients?limit[]=abc` should fail
- [ ] Status: _______________

---

## 📊 TRACKING SUMMARY

### Critical Issues Progress
```
[████░░░░░░] 0/3 issues fixed (0%)
Timeline: Must complete by [DATE]
```

### High Priority Progress
```
[░░░░░░░░░░] 0/6 issues fixed (0%)
Timeline: Must complete by [DATE]
Week 1 hours: 0/16 done
```

### Medium Priority Progress
```
[░░░░░░░░░░] 0/5 issues fixed (0%)
Timeline: Weeks 2-3
Sprint 2 hours: 0/30 done
```

### Test Coverage (Current: <5%)
```
[░░░░░░░░░░] Target: 60%
Unit: 0%
Integration: 0%
E2E: 0%
```

---

## ✅ PRE-PRODUCTION DEPLOYMENT CHECKLIST

Before deploying to production, verify:

### Security Hardening
- [ ] JWT Secret ≠ placeholder, 32+ characters
- [ ] OPENMRS_API_PASSWORD rotated from "Admin123"
- [ ] PostgreSQL password changed from default
- [ ] CORS_ORIGIN set to exact production domains
- [ ] NODE_ENV="production"
- [ ] HTTPS enforced (redirect HTTP to HTTPS)
- [ ] All .env defaults removed
- [ ] No secrets in git history (use `git log -S password`)

### Code Quality
- [ ] All 3 critical issues fixed
- [ ] All 6 high-priority issues fixed
- [ ] Test suite passes: `npm test`
- [ ] Linting passes: `npm run lint`
- [ ] Type checking passes: `npx tsc --noEmit`
- [ ] No console.log() statements left (use logger instead)
- [ ] No hardcoded IPs, ports, credentials

### Database
- [ ] Migrations applied: `npm run db:migrate`
- [ ] Seed data loaded: `npm run db:seed`
- [ ] Backups tested and restorable
- [ ] Foreign key constraints verified
- [ ] Indexes exist for frequently queried columns

### Monitoring & Logging
- [ ] Application logs go to file/centralized logger
- [ ] Audit logs being written successfully
- [ ] Error alerts configured (PagerDuty/Slack)
- [ ] Performance monitoring enabled
- [ ] Security event alerts enabled

### Documentation
- [ ] API documentation updated
- [ ] Deployment runbook written
- [ ] Incident response plan documented
- [ ] Team trained on security procedures
- [ ] Configuration documented in .env.example

---

## 📞 SIGN-OFF

**Audit Completed By**: _______________  
**Date**: _______________  

**Review By**: _______________  
**Date**: _______________  

**Approved for Production By**: _______________  
**Date**: _______________  

---

**Notes/Comments**:
```




```

---

Good luck with the fixes! Contact [tech-lead] with questions.
