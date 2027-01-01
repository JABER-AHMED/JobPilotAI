# JobPilot AI: User Guide

## 1. Install and start

See the Quick start in the [README](../README.md). Open http://localhost:3000.

The agent and the weekday scheduler only run while the server is running (`npm run dev` or `npm start`).

## 2. First-time setup (in this order)

1. **Settings → Application Profile**
   Full name, email, phone, location, skills (comma separated), years of experience, notice period, relocation, and so on. The agent uses only this data to fill forms. Leave a field empty if you don't want it ever auto-filled; questions needing it will go to review.
2. **Settings → CVs**
   Upload a PDF and add its name, version and optional matching text. Use CV Builder to create an editable master for tailored copies. Mark one as default.
3. **Settings → Answers** (optional)
   A reusable library of answers to common questions (for example work authorization). Only **approved** answers are ever used.
4. **Settings → Automation**
   Mode, target roles, allowed locations, min score, limits, and schedule (default weekdays 09:00).

## 3. Daily use

- **Dashboard**: automation status, controls, **Run agent now**, and the latest report.
- **Jobs**: discovered jobs with scores, and a form to add a job manually. Run discovery from here. Filter by source and status, save jobs or tailor a copy of a CV Builder document.
- **Applications**: prepared and submitted applications. **Prepare** builds applications for qualified jobs. Select a published CV before approval. For manual applications use **Already applied?** once you have sent it. Record the recruitment stage as you progress.
- **Review Queue**: everything the agent refused to handle on its own, with the reason.
- **Audit Log**: a full history of agent actions.

## 4. Statuses

| Status | Meaning |
| --- | --- |
| Prepared | Ready; waiting for submission |
| Awaiting approval | Approval mode: needs your click |
| Submitting | In progress |
| Applied | Submitted and confirmation seen |
| Submitted — Verification Uncertain | Submitted but no clear confirmation. Check manually; never retried |
| Skipped — Requires Manual Review | Needs you; see the Review Queue |
| Failed | Duplicate or permanent failure |

## 5. Emergency controls

- **Pause All**: nothing is submitted until resumed.
- **Pause / Resume Agent**
- **Cancel Run**

## 6. Enabling real submission safely

1. Set `ENABLE_BROWSER_SUBMISSION=true` in `.env.local` and install Chromium (see README).
2. Set the mode to **Approval**.
3. Run the agent, review prepared applications, and approve one at a time.
4. Check that the employer received it. Move to **Autonomous** only when you trust the results.

## 7. Troubleshooting

| Problem | Fix |
| --- | --- |
| Nothing is submitted | Check `ENABLE_BROWSER_SUBMISSION=true`, mode isn't Manual, agent isn't paused, limits aren't reached |
| "Executable doesn't exist" | Run `npx playwright-core install chromium chromium-headless-shell` or set `PLAYWRIGHT_CHROMIUM_PATH` |
| Many jobs in the Review Queue | Read the reasons; add approved answers or complete missing profile fields |
| Want a clean slate | Register a separate account to start with an empty workspace |
| Scheduler didn't run | The server must be running at 09:00 on a weekday (it triggers once per day, at or after the set time) |

## Personalised job search

1. Open a listing in **Jobs → Compare requirements** and choose your profile or your profile plus a saved CV. Local matching looks for technologies, related concepts, years and language evidence. Optional AI analysis connects duties to examples and checks that its citations exist. Review gaps yourself. The comparison never changes your automation score.
2. Select a master in **Tailor a copy**. Save any edits, then choose **Suggest edits**. Each pair shows one existing achievement, the proposed wording and a line from the posting. Accept or undo the changes individually, check accuracy, then save or publish. Local suggestions require a recognised technology and a phrase that can be shortened.
3. In **Network**, add the employer name, platform and board ID from the employer's public careers URL. For example, enter `atlas` for `jobs.eu.lever.co/atlas` and select **Lever EU**. Start discovery in **Jobs**. Watchlists share normal scoring, duplicate checks and submission preferences. Removing an employer stops future board checks and keeps existing jobs.
4. Use **Network → Application replies** to run a one-time Gmail or Outlook check. Only confirmed applications are considered. Company, subject and message date must match, and if several roles match, the subject must identify one role. Check the original message before recording a stage. Clear results to discard the review list.
5. After confirmation, open **Applications → Interview practice**. Use **Practice locally** or the optional AI button, answer aloud and reveal each follow-up. Practice uses the job description and the CV text saved at preparation or CV selection. For manually submitted applications, verify that the version matches. Old applications without a text snapshot and uploads without matching text cannot supply practice questions.
6. In **Network → New contact**, save recruiter details and a follow-up date. Due and overdue contacts appear on the dashboard in Stockholm time. Choose **Mark followed up** after contacting the person, then edit the contact to schedule the next reminder. JobPilot sends no reminder emails.

## Interview conversion

Open **Dashboard → Compare interview rates** or **Insights**. Choose a submission window and job source, then select **Apply filters**. Each bar shows the percentage and count of confirmed applications that reached screening, a technical interview or a final interview. Mark the actual stages in **Applications**. An offer alone does not imply a recorded interview.

The selected period includes today in Stockholm time. An interview recorded later still counts toward the month you submitted the application. Older records with no submission date appear only under **All time**. The report compares sources, saved match scores and selected CV versions. Check counts before drawing conclusions. A single successful application can produce a 100% rate.
