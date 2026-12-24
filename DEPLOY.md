# ClaimMesh deployment runbook

Status: prepared locally. Nothing in this runbook has been published or
deployed yet. Muse will execute the selected route after Shrinivas gives
one-tap approval and, where needed, account access is available in the
browser. Shrinivas does not need to run commands manually.

## Preferred route: GitHub + GitHub Pages

1. Confirm the final repository name, visibility and owner account.
2. Create the GitHub repository without adding a README, licence or
   `.gitignore` on GitHub, because those files already exist locally.
3. Add the repository as `origin`, push the local `main` branch, and verify
   the commit and file list on GitHub.
4. In repository **Settings → Pages**, choose **Deploy from a branch**,
   branch `main`, folder `/ (root)`, then save.
5. Wait for the Pages deployment, open the live URL on desktop and mobile,
   run the guided walkthrough, change one workspace setting, add one
   estimate line, and confirm recalculation with no console errors.
6. Replace the repository/live placeholders in `README.md` and
   `SUBMISSION.md`, commit that documentation update, and re-check the live
   page before portal submission.

Expected live URL pattern:
`https://<github-user>.github.io/<repository>/`

## Alternative route: GitHub + Vercel

1. Push the same repository to GitHub as above.
2. In Vercel, choose **Add New → Project**, import the repository, and use
   the static defaults: no build command and output directory `.` / root.
3. Deploy, verify desktop/mobile and the dynamic workspace checks above.
4. Use the Vercel production URL as the live project link and keep GitHub as
   the repository link.

## If GitHub access blocks publishing

Use the first available fallback, in this order:

1. **Vercel or Netlify direct static deploy** of this folder, if account
   access is available, while keeping the local Git history ready to push.
2. **Hack2Skill project-link field:** use the live static URL if only one
   link is accepted; otherwise provide repository first and live URL in the
   contribution summary/elevator pitch only if character limits allow.
3. **Upload-only fallback:** submit the prepared screenshot collage/video
   and research PDF, and state in the contribution summary that the static
   workspace runs locally with `python3 -m http.server 8765`. This is a last
   resort because judges may not be able to inspect code from the portal.

## Pre-publish checklist

- [ ] Repository owner/name/visibility approved
- [ ] No secrets, personal documents or private data in the repo
- [ ] `node tests/run-tests.js` passes
- [ ] README repository/live placeholders replaced
- [ ] Live URL verified on desktop and mobile
- [ ] Challenge 02 collage/video and Challenge 01 PDF are each ≤5MB
- [ ] Final Hack2Skill field values read back before Submit
