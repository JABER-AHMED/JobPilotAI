# JobPilot AI: User Guide

## First run on Vercel

Start at `/demo` to try matching, CV edits and interview questions with fictional examples. For a personal check, sign in with the account you used before the migration. A new account starts empty. If your old jobs or applications are missing, check the sign-in email before importing anything again.

**Manual application is the default.** For supported direct Lever and Greenhouse listings, [connect your Mac worker](ASSISTED_APPLY.md) to review and submit through JobPilot. JobPilot discovers jobs, prepares materials and records progress. You can complete the following checks with paid AI off. The local installation and browser submission instructions later in this guide are for self-hosting.

### Test one role you would actually apply for

Use an open listing you have never added or applied to. Keep the employer's original posting open for comparison. These steps save real changes to your account. Saving a profile or job preferences also updates scores for eligible jobs.

| Step | What to do | What to check |
| --- | --- | --- |
| 1. Profile | In **Settings → Application Profile**, save your name, email, phone, location, skills, languages and years of experience. Reload. | Your details persist. Missing contact details can send a draft to manual review. |
| 2. Preferences | In **Automation & Limits**, keep **Manual**, enter target roles and locations and select a source. Leave daily runs off for this first check. | Reload and verify the preferences. Skills and target roles are required for discovery. |
| 3. CV | In **CV Builder**, create or open a master, add a real achievement, save and **Download PDF**. | Open the file. Check spelling, dates, contact details, page breaks and selectable text. For an existing PDF, **Settings → CVs** accepts up to 4 MB on Vercel. Paste the CV text too. An upload does not create an editable master. |
| 4. Job | In **Jobs → Add a job manually**, paste the employer URL, company, job title, location and full description. Choose **Add and evaluate**, then save the listing. | Find it again under **Saved jobs**. Open **Why this score?** and compare the reasons with the posting. Only qualified jobs show **Prepare application**. |
| 5. Evidence | Open **Compare requirements**, select your saved CV with the profile and choose **Compare locally**. | Check one genuine match and one missing or uncertain requirement against your CV. A comparison does not change the job score. |
| 6. Tailoring | Choose your master and **Tailor a copy**. Review **Suggest edits**, try undo, save the copy, download it and select **Use for applications**. | The original is unchanged. Check the version in **Settings → CVs**. No suggestions can be normal when there is no relevant wording to shorten. |
| 7. Draft | On that qualified job, select **Prepare application**. Open **Applications** and inspect the company, role, cover letter and CV version. | Look for **Prepared**. If needed, choose the correct published version and click **Use this CV**. For **Skipped — Requires Manual Review**, inspect the reason and **Review Queue**. |
| 8. Persistence | Sign out and back in, preferably on another device. Reopen **Saved jobs**, **CV Builder** and **Applications**. | The job, tailored copy and draft are still there. Stop here for a dry run. |

### Check the rest of the workflow

- **Job sources** — Choose **Jobs → Run discovery now**. Read the source warnings and **Audit Log**. Hosted discovery samples up to 12 listings per source. The app waits at least one hour between Platsbanken fetches and six hours for Remotive and Arbeitnow. A second run may skip sources or find only duplicates.
- **Search quality** — Compare **All jobs** with **For you**, which shows qualified jobs without an application. Review the first ten recommendations and record how many you would apply for. Check a few skipped listings for good roles you missed. Adjust one preference at a time.
- **Ranking** — In **For you**, each saved job adds two ranking points for its exact title, ignoring capitalisation. **Not interested** replaces a save, hides the listing from recommendations and bulk preparation, and subtracts two points for its title. Use **All jobs → Restore recommendation** to undo it. A confirmed application that reached an interview adds four points once. The combined adjustment is limited to six points in either direction. Eligibility and displayed match scores stay unchanged.
- **Watchlist and follow-ups** — In **Network**, add one employer using its actual supported board and board ID. Check subsequent discovery runs. Hosted discovery rotates through up to four sources per run. Give a recruiter contact a follow-up date of today and check the dashboard. Reminders appear in the app.
- **After sending** — Apply on the employer's site with the same PDF you selected. Once you have confirmation, choose **Already applied? → Mark as applied**. Record real stages as they happen. Check **Insights** with the correct date range and source. Test **Interview practice → Practice locally** against your submitted CV and job description. Older applications may lack a CV text snapshot.
- **Optional integrations** — Check **Settings → AI usage** before using any AI button. Gmail and Outlook need [separate provider setup](DEPLOY.md#optional-mailbox-checks) and consent for one-time checks. Scheduled discovery also requires host configuration. See the [deployment guide](VERCEL.md) before enabling paid features or scheduling.

### Repeat after a deployment

Open `/api/health` and expect `{"status":"ok"}`. In a signed-out window, opening `/jobs` should take you to login. After signing in, reload **Jobs**, **Applications** and **CV Builder** directly and download a sample PDF. If something fails, capture the path, time with time zone, last action and first redacted Vercel runtime error. Keep cookies, credentials, CV text and personal details private.

For automated checks, run `npm test`, `npm run build` and `npm run test:portal` in order after the [local prerequisites](../README.md#local-setup). The tests use a disposable PostgreSQL database and fictional accounts. They do not exercise your production account, live mailbox, paid provider or real employer submissions.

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
4. Use **Network → Application replies** to run a one-time Gmail or Outlook check. Only confirmed applications are considered. Company, subject and message date must match, and if several roles match, the subject must identify one role. Check the original message, employer and job title. Select **Record stage** to add the suggestion to the application timeline, or **Dismiss** to leave the timeline unchanged. Clear results to discard the review list.
5. After confirmation, open **Applications → Interview practice**. Use **Practice locally** or the optional AI button, answer aloud and reveal each follow-up. Practice uses the job description and the CV text saved at preparation or CV selection. For manually submitted applications, verify that the version matches. Old applications without a text snapshot and uploads without matching text cannot supply practice questions.
6. In **Network → New contact**, save recruiter details and a follow-up date. Due and overdue contacts appear on the dashboard in Stockholm time. Choose **Mark followed up** after contacting the person, then edit the contact to schedule the next reminder. JobPilot sends no reminder emails.

## Market intelligence

Open **Market** for the most recent 500 unique jobs in your account. Choose **Strong · 80+** or **Sweden only** to narrow the sample. These listings may have closed. Counts describe your searches and manual entries, so employers you watch and the queries you run influence the results.

- **Skills employers ask for** counts each recognised technology once per listing. English and Swedish wording helps distinguish requirements, preferences and mentions. A shared alternative such as “React or Vue” counts as a mention. Select a skill to inspect the listings. Check your tags in **Settings → Application Profile**. Separate tags with commas, semicolons or new lines. A missing tag alone cannot explain a rejection.
- **Who is hiring most** ranks employers by listing count, with best match as the first tiebreaker. Open a company to see the roles, matching recruiter contacts and all-time application history. Employer names are matched after trimming spaces and ignoring case. Verify the careers board before choosing **Watch company**. An **Apply with AI** link opens the existing review workflow. It never submits by itself.
- **When jobs appear** uses Stockholm weekdays and hours. Hover, tap or focus an occupied hour to see its count. **Published** includes valid publication timestamps from Platsbanken and Remotive. JobPilot interprets Platsbanken timestamps without an offset as Stockholm time and ignores ambiguous Remotive dates. Older listings remain undated. **Discovered** shows when JobPilot recorded the job.
- **Learning roadmap** prioritises up to three missing skills by required and preferred listing counts. Local practice projects are free. **Personalise with AI** is optional and available to accounts with AI enabled and a daily allowance. It sends recognised skill names and aggregate demand counts. Review the project before adding demonstrated skills to your profile.

## Application journey and worker results

Open **Insights → From discovery to offer**. The chart uses the latest 500 unique listings. Select a coloured band or label to open the corresponding jobs and applications. Filter by saved jobs, score or a recent discovery run. Run summaries count all processed results, including duplicates and invalid records that have no separate listing in the diagram. Only confirmed applications continue to the latest recruitment stage.

**Apply with AI performance** covers all applications. Candidate confirmations are separate from recorded worker attempts. Older records with no method and other automation count separately. Prepared drafts may also be awaiting review. Unverified sends require confirmation before they count as applied. Adjust the minutes per worker send for an illustrative estimate. The app does not time your work. The filters below this panel apply only to interview conversion.

## Interview conversion

Open **Dashboard → Compare interview rates** or **Insights**. Choose a submission window, job source and job title, then select **Apply filters**. Each bar shows the percentage and count of confirmed applications that reached screening, a technical interview or a final interview. Mark the actual stages in **Applications**. An offer alone does not imply a recorded interview.

The selected period includes today in Stockholm time. An interview recorded later still counts toward the month you submitted the application. Older records with no submission date appear only under **All time**. The report compares roles, sources, saved match scores and selected CV versions. Check counts before drawing conclusions. A single successful application can produce a 100% rate.
