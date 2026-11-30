<p align="center">
  <img src="apps/web/public/anything-icon.png" alt="Anything" width="64" height="64" />
</p>

<h1 align="center">Anything</h1>

<p align="center">Keep links, notes, images, and posts in one searchable collection.</p>

<p align="center">
  <a href="https://anything.universallabs.space/">Open the web app</a>
  &nbsp; · &nbsp;
  <a href="https://play.google.com/store/apps/details?id=app.anything.mobile">Get the Android app</a>
  &nbsp; · &nbsp;
  <a href="https://anything.universallabs.space/about/">See the showcase</a>
</p>

![Anything on the web showing a collection of saved design and art posts](apps/showcase/public/assets/web-collection-b98342b550da.jpg)

## Save and find things again

- Save links, posts, images, notes, checklists, Markdown, and code.
- Group saves in folders and subfolders, tag them, and pin the ones you want nearby.
- Search the collection or the folder you have open. Press `/` to jump to search and `N` to open capture on the web.
- Switch between grid, list, and focus views. Select several saves at once to move, pin, or delete them.

## Android and browser extension

On Android, share a link, image, or text from another app to Anything through the share sheet. The web app’s **Download app** button includes a QR code for the same Google Play listing. [Get Anything on Google Play](https://play.google.com/store/apps/details?id=app.anything.mobile).

For Chrome and Edge, open **Download app → Browser extension** to get the ZIP and setup instructions. Extract the archive, enable **Developer mode** on the browser’s extensions page, then choose **Load unpacked** and select the extracted folder. [Download the extension ZIP](https://anything.universallabs.space/anything-extension.zip).

## Backups and sync

The web app saves locally in your browser. Use **Settings → JSON backup** to export or import your collection. To sync with Android, sign in with the same Google account and enable **Cloud sync** in the web account menu.

Cloud sync merges supported saves and folders. Web credentials stay on the device. Secret saves are a separate type and aren’t end-to-end encrypted when synced. [Privacy policy](https://anything.universallabs.space/about/privacy.html) · [Permissions](https://anything.universallabs.space/about/permissions.html).

## Run locally

```sh
npm ci --prefix apps/web
npm run dev
```

The web app lives in `apps/web`, the product site in `apps/showcase`, and the native app in `apps/mobile`. Run `npm run build:full` to bundle the web app and showcase together.
