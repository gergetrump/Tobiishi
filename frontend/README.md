# Tobiishi frontend

React and Vite serve the account screens from `src/App.tsx`. The app uses Amplify Auth to talk directly to Cognito for sign-up, email verification, sign-in, password reset, and sign-out.

For local development, copy `.env.example` to `.env.local` and set the public user pool and app client IDs. See the [Cognito deployment guide](../infra/terraform/cognito/README.md) for the current testing IDs and the account smoke test. Amplify stores session tokens in this browser and refreshes short-lived tokens while the Cognito refresh token is valid. Reloads and frontend deployments preserve the session. Sign out when using a shared device.

## Frontend development

Use Node.js 22.13 or later on the Node 22 line to match GitHub Actions and PDF.js. From this directory run `npm ci`, then `npm run dev`. Plain HTML, CSS, and JavaScript can live alongside React. Use Vite module imports for local dependencies. For additional HTML entry points, configure them as Vite build inputs so the production build includes them.

The lockfile pins KaTeX, PDF.js, Rough.js, and the Newsreader, Fraunces, and Geist variable fonts. Import only the dependencies a page needs. For example, a JavaScript module can use:

```js
import 'katex/dist/katex.min.css';
import renderMathInElement from 'katex/contrib/auto-render';
import '@fontsource-variable/newsreader';
import '@fontsource-variable/fraunces';
import '@fontsource-variable/geist';
import rough from 'roughjs';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
```

Call `renderMathInElement` on the content container after it renders. The font packages expose the CSS families `Newsreader Variable`, `Fraunces Variable`, and `Geist Variable`. Use `getDocument` from the same package and worker version. When integrating the full PDF viewer, test representative PDFs and configure any character maps, standard fonts, and WASM assets it needs. The Vite build serves imported library assets from the same site. YouTube embeds and thumbnails still require browser access to YouTube.

Push or merge frontend changes into `testing` to deploy to the testing site. Promote through a PR into `main`. See the [hosting guide](../infra/terraform/hosting/README.md).

## Testing demo

On the testing site, new users are signed in after confirming their email code. Enter a display name to complete the profile. Bio and photo are optional, and a default avatar is shown when there is no photo. Existing users can edit these fields after signing in. Save, then use **Reload saved profile** to verify persistence. The app crops the picture to a square and stores a small JPEG in the private profile document.

To test invitations with two accounts:

1. Create a group and enter the recipient's email under **Invite a user**, or leave the email blank for a single-use link that any signed-in user can redeem. Copy and share the link within seven days.
2. Open the link in a private browser window. Sign in or create an account. For an email-targeted invite, verify the invited address. The app joins the group automatically after sign-in and profile completion. If a name is missing, enter it and choose **Save and join study group**.
3. Expand **Members** under the group on either account. Expect to see the other account's saved display name and profile picture. Use **Refresh members** after changing a profile or membership.

Choose **Study groups** to switch away from your profile. Owners can open **Configure group**, update the name and description, and add, rename, or remove course topics. Members use **Group details** to read the saved configuration.

Open a study group's **Materials** view to see its configured course topics and files. Choose **Lecture**, **Exercises and solutions**, or **Exam**, then upload a PDF up to 50 MiB. The form shows transfer progress and a separate verification step. It reports the size limit as soon as an oversized file is selected. Another member can use **Refresh files** and download it. The uploader can delete the file from the explorer.

## Study prototype

`/prototype.html` and `/prototype-lesson.html` are standalone pages with dummy data behind an API adapter, for designing the course map and lesson view independently of the backend. See [src/prototype/README.md](src/prototype/README.md).
