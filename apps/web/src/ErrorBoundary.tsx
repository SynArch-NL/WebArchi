// What the user sees when a screen fails while it is drawn (#328). Without a boundary, React
// takes the whole app off the page for an error in any render, and the user is left with an empty
// page. A boundary shows this screen in place of what failed, in both shells, as it stands above
// the choice between them and uses the page's own colours. Archi has no counterpart: its
// workbench reports an error of a part in that part and in its error log.
//
// What is kept and what is lost. Every edit is sent when it is made, so the model holds what the
// app-api stored of them; the reads of the page are kept, as the query client stands above the
// boundaries. What the failed screens held themselves goes with them: a text that was still being
// typed, the selection, the steps of Undo, and the place where a refusal is reported. So an edit
// that was still being sent when the screen failed can be refused unseen, and the screen says
// that such an edit may not be stored. The user stays signed in.
//
// Code that could not be loaded. A screen that loads its code when it is first shown (`lazy`)
// fails here too when that code cannot be fetched: the page is older than the installation's
// update, or the connection is gone for a moment. React keeps the refusal of such an import and
// asks the network no more, so drawing anew can never help; only loading the page again can.
// The screens wrap their imports in `loaded`, which makes the refusal a `LoadError`, and for
// that error the screen offers to reload the page in place of the two ways on.
//
// The boundary stands in two places (main.tsx and session/SessionGate.tsx): around the screens of
// a session, within what is built anew for another user, so that an error of one user's screens
// ends with that user's session and is never shown to the next one; and around the whole page,
// for the gate and the login themselves. An error outside a render, in a handler or a promise,
// reaches no boundary; the screens report those themselves.

import { Component, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { takeDropped } from './editing/droppedTyping.ts';
import styles from './session/Session.module.css';

/** Code of a screen that could not be loaded; its cause is what the import was refused with. */
export class LoadError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = 'LoadError';
  }
}

/** An import for `lazy` whose refusal the boundary recognises: `lazy(() => loaded(import(…)))`. */
export function loaded<Module>(importing: Promise<Module>): Promise<Module> {
  return importing.catch((cause: unknown) => {
    throw new LoadError(cause);
  });
}

interface Failure {
  readonly error: unknown;
}

export class ErrorBoundary extends Component<
  { readonly children: ReactNode },
  { readonly failure: Failure | undefined }
> {
  override state: { readonly failure: Failure | undefined } = { failure: undefined };

  static getDerivedStateFromError(error: unknown): { readonly failure: Failure } {
    return { failure: { error } };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    // For whoever looks into it: the error with the components it came through.
    console.error('A screen of WebArchi failed while it was drawn.', error, info.componentStack);
  }

  private readonly retry = (): void => {
    this.setState({ failure: undefined });
  };

  override render(): ReactNode {
    const { failure } = this.state;
    return failure === undefined ? (
      this.props.children
    ) : (
      <ErrorScreen error={failure.error} onRetry={this.retry} />
    );
  }
}

/** The screen in place of what failed: what happened, what is kept, and the ways on. */
function ErrorScreen({
  error,
  onRetry,
}: {
  readonly error: unknown;
  readonly onRetry: () => void;
}) {
  const { t } = useTranslation();
  // Its text says that what was still being typed is lost, so no screen after it tells so too (#571).
  useEffect(() => {
    takeDropped();
  }, []);
  // Another route, by the browser's Back or a link the user follows, is drawn anew.
  useEffect(() => {
    window.addEventListener('hashchange', onRetry);
    return () => {
      window.removeEventListener('hashchange', onRetry);
    };
  }, [onRetry]);
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof LoadError) {
    return (
      <div role="alert" className={styles.centered}>
        <h1>{t('app.error.title')}</h1>
        <p>{t('app.error.notLoaded')}</p>
        <p>{t('app.error.reason', { message })}</p>
        <p className={styles.errorActions}>
          <button
            type="button"
            className={styles.primary}
            onClick={() => {
              window.location.reload();
            }}
          >
            {t('app.error.reload')}
          </button>
        </p>
      </div>
    );
  }
  return (
    <div role="alert" className={styles.centered}>
      <h1>{t('app.error.title')}</h1>
      <p>{t('app.error.text')}</p>
      <p>{t('app.error.reason', { message })}</p>
      <p className={styles.errorActions}>
        <button type="button" className={styles.primary} onClick={onRetry}>
          {t('app.error.retry')}
        </button>
        <button
          type="button"
          className={styles.secondary}
          onClick={() => {
            // The library, drawn anew: at once when the route is the library's already, and
            // otherwise as the route changes.
            if (window.location.hash === '' || window.location.hash === '#/') {
              onRetry();
            } else {
              window.location.hash = '#/';
            }
          }}
        >
          {t('app.error.library')}
        </button>
      </p>
    </div>
  );
}
