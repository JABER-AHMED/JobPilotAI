# Apply with AI

JobPilot can prepare a draft in the web app, show which form fields it can fill and submit a compatible form from your Mac after your review. Use it only where the employer permits automation. Each job requires a separate approval. Scheduled discovery never approves applications.

## Connect your Mac

1. Deploy this revision to Vercel. Keep `CV_STORAGE=postgres`, `ENABLE_BROWSER_SUBMISSION=false` and manual mode. No new database migration, public port or worker hosting account is needed.
2. On your trusted Mac, use the same project revision. Use the private owner-readable `.env.vercel.local` file from the [Neon runtime setup](VERCEL.md). The worker reads its restricted Neon URL. Never share the file or replace the URL with a database owner login.
3. In the project folder run `npm ci` if dependencies are missing, then `npx playwright-core install chromium chromium-headless-shell`. Run `npm run vercel:verify` to check the restricted database login.
4. Sign in to your own production account. Open **Applications → Connect your Mac worker**. Copy the command shown there. It includes your account ID. The worker processes only the account you specify.
5. Run the command in Terminal and leave the Mac awake. Reload Applications to see **Worker recently online**. The worker polls about every 12 seconds when idle. Stop it with **Ctrl+C** after the queue finishes. Polling can keep Neon awake and consume plan allowances.

## Apply to a job

1. Save your profile, contact details, real skills and job preferences. Add an editable master in CV Builder or publish a PDF. Use the Answer Library for reusable, approved answers.
2. Open **Jobs**. Qualified listings with a recognised direct Greenhouse or Lever URL show **Apply with AI**. You can also add a direct listing manually. Company career sites, other job boards, sign-ins, challenges and complex forms may require manual application.
3. Choose the best published CV or tailor a copy of a master. Tailoring reorders existing skills and achievements. It leaves the original intact. The optional Anthropic checkbox uses your AI allowance to draft a letter for a new application. If AI is unavailable or validation fails, JobPilot uses a template. Existing drafts retain their CV and letter.
4. Select **Queue for review**. The worker loads the form without filling it. If the site or required questions are unsupported, review the reason in Applications. Never assume every listing from a supported provider will work.
5. In **Applications**, open **Download application PDF**, verify the destination and check the proposed fields. A letter is sent only if a matching field appears in the preview. To make changes, cancel the request, update the draft, profile or answer library and request a new preview.
6. Only when ready to apply, check the authorisation box and select **Approve and submit**. The worker can now enter personal information and upload the CV. An employer may receive data as fields are filled. Cancellation is available until the worker claims the approved request.
7. Look for **Applied** or **Submitted — Verification Uncertain**. For uncertain results check the employer portal or your inbox first. JobPilot never automatically retries an uncertain submission. If confirmed, use **Already applied?** to record it. If applying manually instead, cancel the queued request first.

## Queue and privacy

- The account queue holds up to 30 requests. Inspection requests expire after 24 hours, previews after 30 minutes and unused approvals after five minutes. Expired entries are removed during worker processing. A stopped worker cannot process cancellations or approvals in the browser, but you can still cancel a queued request from the website.
- Preview values, including personal details, are held in account-scoped Neon settings. Cancelling or completing the task removes the preview. The application, selected CV, letter and audit history remain. The worker removes its temporary PDF directory on normal exit.
- The worker checks for pauses, duplicates, limits and changed fields. A change to the reviewed answers or CV requires a new review. A browser interruption around the submission click may leave the result uncertain. Restart the worker for expired task cleanup.
- The worker does not solve CAPTCHAs, sign in, approve legal declarations or send answers to unknown required questions. It uses saved details and approved answers. If manual work is required, use the listing link.

## Verify without applying

Run `npm test`, `npm run build` and `npm run test:portal`. The automated browser submission test intercepts the fictional board requests in memory. The portal test queues and cancels a fictional request using a disposable database. To check a permitted listing without sending, stop after inspecting the preview and click **Cancel request**.
