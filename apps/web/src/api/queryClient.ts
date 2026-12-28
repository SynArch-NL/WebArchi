// The query client of the app: its cache remembers which reads were told that their object is gone or
// not for the user, whichever screen made them (`panelReads.ts`, #596).

import { QueryCache, QueryClient, type DefaultOptions } from '@tanstack/react-query';

import { keepAnswer } from './panelReads.ts';

export const createQueryClient = (queries: DefaultOptions['queries']): QueryClient =>
  new QueryClient({
    queryCache: new QueryCache({ onError: keepAnswer }),
    defaultOptions: { queries: { ...queries } },
  });
