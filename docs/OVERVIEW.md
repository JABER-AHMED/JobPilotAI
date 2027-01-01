# JobPilot AI: Overview

## What is it?

JobPilot AI is a personal assistant that applies for jobs on your behalf, within rules you set. Think of it as a careful junior recruiter who works every weekday morning: it looks for jobs, picks the ones that fit you, prepares an application, and submits it. When it is unsure about anything, it stops and asks you instead of guessing.

## Who is it for?

Job seekers who apply to many roles and want to save time without losing control or sending out misleading applications.

## What it does

1. **Finds jobs** from Platsbanken (Sweden's national job board, via Arbetsförmedlingen), Remotive and Arbeitnow, plus jobs you add manually. LinkedIn, Indeed and similar sites are deliberately not used: they have no public job API and forbid automated scraping and applying.
2. **Scores each job** from 0 to 100 against your target roles, skills, location, experience and employment type. Only jobs at or above your minimum score (default 70) go forward.
3. **Skips unsuitable jobs** automatically (wrong location, wrong type, red flags in the posting).
4. **Prepares the application**: picks the best CV, writes a cover letter, and answers form questions from your saved profile.
5. **Checks everything before submitting**: required information present, CV file exists, no made-up claims.
6. **Submits and verifies**: fills in the employer's web form, submits, and looks for a confirmation message.
7. **Tracks outcomes** from confirmed applications to interviews and offers.
8. **Reports**: a daily summary of what was found, applied to, skipped, and what needs you.

## The three modes

| Mode | Behaviour |
| --- | --- |
| **Manual** | Finds and prepares only. Never submits. You apply yourself. |
| **Approval** | Prepares applications and waits for you to click Approve on each. |
| **Autonomous** | Submits by itself, within your limits. |

## Your limits (defaults)

10 applications per day, 50 per week, at most 3 per company per week, 1 per role at the same company, minimum match score 70. All are editable.

## What it will never do

- Make up answers, experience, or qualifications. If your profile doesn't have the answer, the job goes to the review queue.
- Get past CAPTCHAs, logins, two-factor prompts, payment pages, or bot protection.
- Pretend to be someone else or hide that it is automated.
- Apply twice to the same job.
- Keep going when you press **Pause All** or **Cancel Run**.

## When it asks for your help

Jobs appear in the **Review Queue** as "Skipped — Requires Manual Review", with the reason: for example a CAPTCHA, a required salary question, a consent checkbox, or a multi-step form. Fix the cause (for example, add an approved answer in your answer library) and mark the item resolved, or apply manually.

## If it can't confirm a submission

The application is marked **Submitted — Verification Uncertain** and is never retried, to avoid double-applying. Check the employer's confirmation email or portal.

## Audit trail

Every decision (discovered, scored, skipped, validated, submitted, confirmed, blocked) is written to the **Audit Log**, so you can see exactly what the agent did and why.

## Current scope and limits

- Separate accounts. Runs on your own computer or on a private server (see docs/DEPLOY.md).
- Supports simple single-page application forms. Multi-step and account-based portals go to manual review.
- Real submission is **off** until you enable it, and has only been tested on a local test form, not on live employer sites. Start in Approval mode.
- You remain responsible for the truthfulness of your profile and for complying with each site's terms.
