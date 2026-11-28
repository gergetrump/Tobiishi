# Tobiishi frontend

React and Vite serve the account screens from `src/App.tsx`. The app uses Amplify Auth to talk directly to Cognito for sign-up, email verification, sign-in, password reset, and sign-out.

For local development, copy `.env.example` to `.env.local` and set the public user pool and app client IDs. See the [Cognito deployment guide](../infra/terraform/cognito/README.md) for the current testing IDs and the account smoke test. The browser keeps session tokens in memory, so reloading the app requires signing in again.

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
