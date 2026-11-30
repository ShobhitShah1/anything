# Anything website

`apps/showcase/` is the separate, dependency-free product website and policy source. The collection web app is in `apps/web/`; Android and iOS code is in `apps/mobile/`.

## Edit one JSON file

Open `public/site-config.json`. It contains:

- `links`: the real HTTPS web-app, Google Play and App Store URLs. Empty links stay hidden; no fake download buttons.
- `operator`: legal owner, country, public postal address and support/privacy email. This is public information only. Never put API keys, service-account JSON or private credentials here.
- `legal`: effective date, minimum age, retention, transfers, legal bases, jurisdiction and whether account-deletion requests are operational.
- `pages`: all privacy, permissions, terms and deletion copy. You can edit the text without changing the page renderer.

Keep `legal.publicationReady` false until identity/contact details and the actual processing, retention and legal obligations have been reviewed for the markets served. Blank operator fields cannot silently produce a final policy. An email link is not an automated deletion service. Set `accountDeletionRequestsEnabled` true only after a real inbox and an identity-checked deletion process are operational. The current app also needs a tested in-app account-deletion request path before a store release requiring it.

Store pricing is deliberately read from the purchase flow, not invented on the site. The terms describe the current three free responses and 100 Pro responses per UTC calendar month. Update the copy if the product changes.

## Check and preview

After editing policy settings, run `node apps/showcase/render-legal.mjs` from the repository root. Then run `npm run check` and `npm run preview` from this folder. The local URL is `http://127.0.0.1:5182`. No install or build is needed. `public/` is the complete static site, intentionally tracked here.

The hero artwork is `public/assets/hero-space.webp` (132 KB), made with the built-in imagegen tool using the owner's existing `footer-space.webp` as the visual reference. Prompt: match the two-tone ivory/charcoal pixel clusters and ordered dithering; create a 3:1 panorama with a modest ringed planet, lunar observatory on the right, low crater landscape, and clear left starfield for type; no text, logos or color. The mobile hero reuses `footer-space-mobile.webp`. The desktop hero stays at a readable height without zooming the art. The app preview rises over it on scroll.

## Legal pages

- `privacy.html`
- `permissions.html`
- `terms.html`
- `delete-account.html`

These are release-review drafts, not a claim of compliance or a completed account-deletion backend. Before using them as store privacy/terms URLs, publish them on a public domain, complete the settings, verify provider handling and test the deletion process. A private Sites preview cannot serve as a publicly accessible store policy URL.

## Deployment

The **Deploy to Cloudflare Pages** workflow in `.github/workflows/deploy.yml` builds the web app, checks the site, and packages the showcase and policies under `/about/`. The web app is served at the domain root. A push to `main` or a manual workflow run deploys both.

Visual direction for the illustrated redesign: [Surfsky on Behance](https://www.behance.net/gallery/256361907/Surfsky-Website-Branding-for-Antidetect-Browser/modules/1495010417), adapted through original neutral artwork and Anything's real interface. No reference images or third-party branding are included in the shipped assets.

Space art reference: [NASA's retrofuturistic space art](https://www.nasa.gov/image-article/retrofuturistic-nasa-space-art/) for the observatory atmosphere. The shipped pixel illustration is original; no NASA imagery or branding is used.

The Android section places the collection screen at the center of the layout, with the headline and Google Play link around it on desktop. The web preview is a browser capture of the current app after importing the owner’s demo collection into a separate local preview. The JSON export itself stays outside the published assets.

The owner's original three-column footer layout is retained. Only its background is replaced by `footer-valley.webp` (159 KB): original imagegen artwork in the same two-tone dithered style, showing a rover trail, stone arch and lunar valley, without the hero's planet or observatory. The mobile hero still uses the original footer mobile artwork.

Policy pages use the same charcoal/ivory theme as the showcase. Their complete contents, page titles, section navigation and contact links are generated into static HTML, so they remain readable without JavaScript. Edit their source in `public/site-config.json`, then regenerate the pages; `check.mjs` catches stale generated output. Preview startup and Pages packaging also regenerate them.

The web preview keeps the complete screenshot visible within the viewport using `object-fit: contain`.

The local empty-collection welcome uses original quiet crescent-moon and low lunar-horizon scenery (`public/welcome-moon.webp` in the repository root) as a full-viewport decorative background, with a prominent Google sign-in action. No generated arch illustration is used. UI edits remain local until the owner approves publishing.
