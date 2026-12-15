# Build, test and publish

The repository produces a static site, a Rust core with Python and WebAssembly bindings, and
this book. All three are built from the same checkout. There is no application server to
deploy and no database migration to run. The deployment is the set of files produced by the
build.

## Repository surfaces

The Rust workspace contains the core model and its language bindings:

- `core/` holds the cargo, voyage, market and valuation model. It has no browser, Python or
  file-system logic.
- `bindings/wasm/` compiles the core for the browser. It translates documents into the core's
  types and snapshots back out. It is loaded only by the advisory valuation worker.
- `bindings/python/` exposes the same core to Python through `maturin`.
- `analysis/` runs Python analyses over cases; `cases/` holds versioned inputs; `tools/routes/`
  generates and validates the sea and canal network.

The web application is plain ES modules under `app/`. `scripts/build-app.sh` copies it to
`dist/`, copies the MapLibre CSP build, its worker and stylesheet from `node_modules`, and
builds the WebAssembly package into `dist/wasm` if `wasm-pack` is installed. The app does not
bundle its modules; the browser loads them directly. The same-origin CSP worker is part of the
copied assets, not generated at runtime.

The documentation is an mdBook in `book/`. Its source uses the existing specifications in
`docs/` through include directives, so those files remain the single source for the normative
clauses. The build outputs the book to `dist/book`, beside the app.

## Local commands

The documented development loop is:

```sh
npm ci
./scripts/build-app.sh
node scripts/serve-dist.mjs
```

Then open the app at `http://127.0.0.1:4173/lng-justin-model/`. To include the book, install
mdBook and run:

```sh
npm run build:site
./scripts/serve-dist.mjs
```

The server serves `dist` under `/lng-justin-model/` and redirects a directory path such as
`/book` to `/book/` so that the book's relative links resolve correctly. It is a development
server with no caching or compression promises; GitHub Pages serves the published site.

The full front-end check is `npm run verify:ui`. It runs the state and specification checks,
the Node unit tests, builds the app and book, checks the generated book, and runs the Playwright
browser suite. Rust and Python have their own commands:

```sh
cargo test --workspace
cd bindings/python && maturin build --release
python -m unittest discover -s bindings/python/tests -v
```

## Continuous integration and publishing

`.github/workflows/pages.yml` has four jobs. The Rust job checks formatting, clippy and the
workspace tests. The Python job builds the binding, installs it and runs the Python tests and
the scenario sweep. The web job installs Node, Playwright and the WebAssembly toolchain plus
mdBook, runs the front-end verification and uploads `dist` as the site artifact. The deploy job
downloads that artifact and publishes it to GitHub Pages.

The jobs are separate because a failure should identify which surface broke. The deploy
depends on all three, so a broken model or a broken book does not replace the published site. A
pull request runs the checks but does not deploy; a push to the main branch or a manual
workflow dispatch deploys. The deploy job has the Pages permissions and uses the standard
Pages artifact and deployment actions. The repository does not keep built output in Git.

The book is built in the same web job as the app and included in the same artifact. This avoids
two deployments racing to replace each other. The mdBook version is installed in the job rather
than assumed from the runner image, so a book that builds locally against a known version also
builds in CI.

## What the checks cover

The Node tests cover the pure physical and commercial rules: route and canal calculations,
cargo state and quote generation, view functions, commercial commands and idempotency,
contract policies and nomination rules, scenario events and branches, valuation summaries and
the validators. They do not need a browser. They are fast enough to run on every change and
they test the parts that are difficult to inspect through the interface.

The Playwright suite runs the built site in a browser. It covers navigation, live DOM
preservation, selection and review sheets, sale and diversion flows, the contract lanes and
nominations, scenario advance and comparison, stale masking and the map. The map tests include
the same-origin worker, delayed and failed geometry, a browser without WebGL, and a lost WebGL
context. The book tests open `/book`, follow its navigation and check its internal links.

The generated-book check is a small Node script that reads the output rather than trusting a
successful build. It verifies the expected chapters exist, follows internal links to files and
fragments, checks that no page needs an external asset and confirms that included
specifications were expanded. A link that worked only because a source file existed in the
repository, but not in the published book, is caught there.

## Provenance and release discipline

The numerical inputs and their sources are recorded in `docs/provenance.md`. The model's
assumptions and limits are part of the normative documents, not a marketing caveat added at
release. When a rule changes, its specification and tests change with it; the book may need a
new explanation, but it does not acquire a second copy of the rule. When a normative document
changes, the book page that includes it changes on the next build.

The release is therefore simple to state: the main branch that passed the Rust, Python and web
jobs is the site that Pages publishes. The versioned inputs and deterministic authority mean
that a reader can reproduce a described run from the code and the data in that checkout. The
book is part of the same artifact because the explanation and the behaviour it describes
should not drift apart.
