# JobPilot AI: User Guide

## 1. Install and start

See the Quick start in the [README](../README.md). Open http://localhost:3000.

The agent and the weekday scheduler only run while the server is running (`npm run dev` or `npm start`).

## 2. First-time setup (in this order)

1. **Settings → Application Profile**
   Full name, email, phone, location, skills (comma separated), years of experience, notice period, relocation, and so on. The agent uses only this data to fill forms. Leave a field empty if you don't want it ever auto-filled; questions needing it will go to review.
2. **Settings → CVs**
   Add a CV: a name, version, the absolute file path of the PDF on this computer, and optional text (used to pick the best CV per job). Mark one as default.
3. **Settings → Answers** (optional)
   A reusable library of answers to common questions (for example work authorization). Only **approved** answers are ever used.
4. **Settings → Automation**
   Mode, target roles, allowed locations, min score, limits, and schedule (default weekdays 09:00).

## 3. Daily use

- **Dashboard**: automation status, controls, **Run agent now**, and the latest report.
- **Jobs**: discovered jobs with scores, and a form to add a job manually. Run discovery from here.
- **Applications**: prepared and submitted applications. **Prepare** builds applications for qualified jobs. In Approval mode, press **Approve** to submit.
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
| Want a clean slate | Stop the server and delete `data/jobpilot.db` |
| Scheduler didn't run | The server must be running at 09:00 on a weekday (it triggers once per day, at or after the set time) |
